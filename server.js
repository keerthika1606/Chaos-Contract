'use strict';
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
const SCENARIOS = require('./data/scenarios');
const OBJECTIVES = require('./data/objectives');

const OBJ_BY_ID = new Map(OBJECTIVES.map((o) => [o.id, o]));
const secs = (name, def) => { const v = Number(process.env[name]); return (Number.isFinite(v) && v > 0 ? v : def) * 1000; };

const CFG = {
  PORT: Number(process.env.PORT) || 3000,
  PROPOSE_MS: secs('PROPOSE_SECONDS', 60),
  VOTE_MS: secs('VOTE_SECONDS', 30),
  REVEAL_MS: secs('REVEAL_SECONDS', 20),
  GRACE_MS: secs('RECONNECT_GRACE_SECONDS', 60),
  ROUNDS: 3, MIN_PLAYERS: 3, MAX_PLAYERS: 8,
  NICK_MAX: 16, PROPOSAL_MIN: 3, PROPOSAL_MAX: 160, CHAT_MAX: 200, CHAT_HISTORY: 60,
  CHAT_RATE_COUNT: 5, CHAT_RATE_WINDOW_MS: 5000
};

const rooms = new Map();
const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.size }));
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 16 * 1024 });

class GameError extends Error {}
const rid = (n = 8) => crypto.randomBytes(n).toString('hex');
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  let c;
  do { c = ''; for (let i = 0; i < 5; i++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]; } while (rooms.has(c));
  return c;
}
// Strip control/bidi characters and collapse whitespace. Rendering is done with textContent on the client.
function clean(s, max) {
  if (typeof s !== 'string') return '';
  return s.replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const connectedPlayers = (room) => [...room.players.values()].filter((p) => p.connected);

function validNick(raw) {
  const nick = clean(raw, CFG.NICK_MAX + 1);
  if (!nick) throw new GameError('Please enter a nickname.');
  if (nick.length > CFG.NICK_MAX) throw new GameError(`Nicknames are limited to ${CFG.NICK_MAX} characters.`);
  return nick;
}

// ---------- state broadcast (personalised per player: never leaks others' objectives) ----------
function stateFor(room, me) {
  const rd = room.rd;
  const inRound = !!rd && room.phase !== 'lobby';
  const players = [...room.players.values()].map((p) => ({
    id: p.id, nick: p.nick, score: p.score, connected: p.connected, isHost: p.id === room.hostId,
    participating: !!(inRound && rd.objectives.has(p.id)),
    submitted: !!(inRound && rd.proposals.has(p.id)),
    voted: !!(inRound && rd.votes.has(p.id))
  }));
  let objective = null;
  if (inRound && rd.objectives.has(me.id)) { const o = OBJ_BY_ID.get(rd.objectives.get(me.id)); objective = { text: o.text, points: o.points }; }
  const myProp = inRound ? rd.proposals.get(me.id) : null;
  return {
    code: room.code, phase: room.phase, round: room.round, totalRounds: CFG.ROUNDS,
    serverNow: Date.now(), deadline: room.deadline, hostId: room.hostId, you: me.id, players,
    scenario: inRound ? rd.scenario : null, objective,
    myProposal: myProp ? myProp.text : null,
    myVote: room.phase === 'voting' ? rd.votes.get(me.id) || null : null,
    ballot: room.phase === 'voting' ? rd.ballot.map((id) => { const p = rd.propById.get(id); return { id, text: p.text, mine: p.owner === me.id }; }) : null,
    results: room.phase === 'reveal' || room.phase === 'final' ? rd.results : null,
    limits: { min: CFG.MIN_PLAYERS, max: CFG.MAX_PLAYERS, proposal: CFG.PROPOSAL_MAX, chat: CFG.CHAT_MAX, nick: CFG.NICK_MAX }
  };
}
function broadcast(room) {
  for (const p of room.players.values()) if (p.connected) io.to(p.socketId).emit('state', stateFor(room, p));
}
function pushChat(room, msg) {
  room.chat.push(msg);
  if (room.chat.length > CFG.CHAT_HISTORY) room.chat.shift();
  io.to(room.code).emit('chat:message', msg);
}
const sysChat = (room, text) => pushChat(room, { id: rid(4), ts: Date.now(), system: true, text });

// ---------- phase machine ----------
function setPhase(room, phase, ms, next) {
  clearTimeout(room.timer);
  room.phase = phase;
  room.deadline = ms ? Date.now() + ms : 0;
  room.nextFn = next || null;
  room.timer = ms ? setTimeout(() => { room.timer = null; try { next(); } catch (e) { console.error(e); } }, ms) : null;
  broadcast(room);
}

function startMatch(room) {
  if (connectedPlayers(room).length < CFG.MIN_PLAYERS) throw new GameError(`Need at least ${CFG.MIN_PLAYERS} connected players to start.`);
  for (const p of room.players.values()) p.score = 0;
  let pool = SCENARIOS.filter((s) => !room.recentScenarios.includes(s.id));
  if (pool.length < CFG.ROUNDS) { room.recentScenarios = []; pool = SCENARIOS; }
  room.matchScenarios = shuffle(pool).slice(0, CFG.ROUNDS);
  room.recentScenarios.push(...room.matchScenarios.map((s) => s.id));
  room.round = 0;
  room.matchNo++;
  sysChat(room, `Match ${room.matchNo} started! ${CFG.ROUNDS} rounds.`);
  startRound(room);
}

function startRound(room) {
  room.round++;
  const participants = connectedPlayers(room);
  const pool = OBJECTIVES.filter((o) => (o.minRound || 1) <= room.round);
  let fresh = shuffle(pool.filter((o) => !room.recentObjectives.includes(o.id)));
  if (fresh.length < participants.length) { room.recentObjectives = []; fresh = shuffle(pool); }
  const objectives = new Map();
  participants.forEach((p, i) => { objectives.set(p.id, fresh[i].id); room.recentObjectives.push(fresh[i].id); });
  while (room.recentObjectives.length > 20) room.recentObjectives.shift();
  room.rd = {
    scenario: room.matchScenarios[room.round - 1], objectives,
    nicks: new Map(participants.map((p) => [p.id, p.nick])),
    proposals: new Map(), propById: new Map(), votes: new Map(), chats: new Map(),
    submitSeq: 0, ballot: [], results: null,
    scoresBefore: new Map(participants.map((p) => [p.id, p.score]))
  };
  setPhase(room, 'proposing', CFG.PROPOSE_MS, () => endProposing(room));
}

function endProposing(room) {
  const rd = room.rd;
  rd.ballot = shuffle([...rd.proposals.values()]).map((p) => p.id);
  if (rd.proposals.size < 2) { sysChat(room, 'Not enough proposals to vote on — skipping the vote.'); return endVoting(room); }
  setPhase(room, 'voting', CFG.VOTE_MS, () => endVoting(room));
}

function endVoting(room) {
  const rd = room.rd;
  const votesFor = new Map(rd.ballot.map((id) => [id, 0]));
  for (const propId of rd.votes.values()) votesFor.set(propId, (votesFor.get(propId) || 0) + 1);
  const maxVotes = Math.max(0, ...votesFor.values());
  const order = [...rd.proposals.values()].sort((a, b) => a.seq - b.seq).map((p) => p.owner);
  const objectives = [];
  for (const [pid, objId] of rd.objectives) {
    const obj = OBJ_BY_ID.get(objId);
    const prop = rd.proposals.get(pid);
    const myVote = rd.votes.get(pid) || null;
    const voted = myVote ? rd.propById.get(myVote) : null;
    const others = [...rd.scoresBefore].filter(([k]) => k !== pid);
    const minS = Math.min(...others.map(([, s]) => s)), maxS = Math.max(...others.map(([, s]) => s));
    const ctx = {
      nick: rd.nicks.get(pid), proposal: prop ? prop.text : null, submitted: !!prop,
      votesReceived: prop ? votesFor.get(prop.id) || 0 : 0, maxVotes,
      submitRank: order.indexOf(pid), submitCount: order.length,
      myVote, votedText: voted ? voted.text : null, votedVotes: voted ? votesFor.get(voted.id) : 0, votedOwner: voted ? voted.owner : null,
      chats: rd.chats.get(pid) || [],
      otherNicks: [...rd.nicks].filter(([k]) => k !== pid).map(([, n]) => n),
      lastPlaceIds: others.filter(([, s]) => s === minS).map(([k]) => k),
      leaderIds: others.filter(([, s]) => s === maxS).map(([k]) => k)
    };
    let completed = false;
    try { completed = !!obj.check(ctx); } catch (e) { console.error('objective check failed', objId, e); }
    const voteGain = ctx.votesReceived * 100;
    const objGain = completed ? obj.points : 0;
    const player = room.players.get(pid);
    if (player) player.score += voteGain + objGain;
    objectives.push({ playerId: pid, nick: ctx.nick, objective: obj.text, points: obj.points, completed, voteGain, objGain, total: voteGain + objGain });
  }
  const proposals = rd.ballot.map((id) => {
    const p = rd.propById.get(id);
    return { id, text: p.text, owner: p.owner, ownerNick: rd.nicks.get(p.owner), votes: votesFor.get(id) || 0,
      voters: [...rd.votes].filter(([, v]) => v === id).map(([vid]) => rd.nicks.get(vid)) };
  }).sort((a, b) => b.votes - a.votes);
  rd.results = { round: room.round, proposals, objectives, skippedVote: rd.proposals.size < 2 };
  const last = room.round >= CFG.ROUNDS;
  setPhase(room, 'reveal', CFG.REVEAL_MS, () => (last ? finishMatch(room) : startRound(room)));
}

function finishMatch(room) {
  const top = [...room.players.values()].sort((a, b) => b.score - a.score)[0];
  if (top) sysChat(room, `Match over! ${top.nick} wins with ${top.score} points.`);
  setPhase(room, 'final', 0, null);
}

// Advance early when every connected participant has acted.
function checkProgress(room) {
  const rd = room.rd;
  if (!rd) return;
  const active = connectedPlayers(room).filter((p) => rd.objectives.has(p.id));
  if (room.phase === 'proposing') {
    if (active.length && active.every((p) => rd.proposals.has(p.id))) endProposing(room);
  } else if (room.phase === 'voting') {
    const eligible = active.filter((p) => rd.ballot.some((id) => rd.propById.get(id).owner !== p.id));
    if (eligible.every((p) => rd.votes.has(p.id))) endVoting(room);
  }
}

// ---------- membership ----------
function attach(room, player, socket) {
  player.socketId = socket.id;
  player.connected = true;
  clearTimeout(player.removeTimer);
  player.removeTimer = null;
  socket.join(room.code);
  socket.data.roomCode = room.code;
  socket.data.playerId = player.id;
}
function addPlayer(room, nick, socket) {
  const player = { id: rid(6), token: rid(16), nick, socketId: null, connected: true, score: 0, chatTimes: [], removeTimer: null };
  room.players.set(player.id, player);
  attach(room, player, socket);
  return player;
}
function reassignHost(room) {
  const next = connectedPlayers(room)[0] || [...room.players.values()][0];
  if (next && next.id !== room.hostId) { room.hostId = next.id; sysChat(room, `${next.nick} is now the host.`); }
}
function removePlayer(room, pid, reason) {
  const p = room.players.get(pid);
  if (!p) return;
  clearTimeout(p.removeTimer);
  room.players.delete(pid);
  const s = p.socketId && io.sockets.sockets.get(p.socketId);
  if (s) { s.leave(room.code); s.data.roomCode = null; s.data.playerId = null; }
  if (room.players.size === 0) { clearTimeout(room.timer); rooms.delete(room.code); return; }
  sysChat(room, `${p.nick} ${reason}.`);
  if (room.hostId === pid) reassignHost(room);
  broadcast(room);
  checkProgress(room);
}
function leaveCurrent(socket) {
  const room = rooms.get(socket.data.roomCode);
  if (room && socket.data.playerId) removePlayer(room, socket.data.playerId, 'left the room');
}
function ctxOf(socket) {
  const room = rooms.get(socket.data.roomCode);
  const player = room && room.players.get(socket.data.playerId);
  if (!room || !player || player.socketId !== socket.id) throw new GameError('You are not in a room.');
  return { room, player };
}
function requireHost(room, player) { if (room.hostId !== player.id) throw new GameError('Only the host can do that.'); }
function requireParticipant(room, player) {
  if (!room.rd || !room.rd.objectives.has(player.id)) throw new GameError('You are not playing this round — you will join next round.');
}

// ---------- socket handlers ----------
function on(socket, event, fn) {
  socket.on(event, (payload, ack) => {
    if (typeof ack !== 'function') ack = () => {};
    const p = payload && typeof payload === 'object' ? payload : {};
    try { ack({ ok: true, ...(fn(p) || {}) }); }
    catch (e) {
      if (e instanceof GameError) ack({ ok: false, error: e.message });
      else { console.error(e); ack({ ok: false, error: 'Unexpected server error.' }); }
    }
  });
}

io.on('connection', (socket) => {
  on(socket, 'room:create', (p) => {
    const nick = validNick(p.nick);
    leaveCurrent(socket);
    const room = { code: newCode(), hostId: null, players: new Map(), phase: 'lobby', round: 0, deadline: 0, timer: null, nextFn: null,
      rd: null, chat: [], recentScenarios: [], recentObjectives: [], matchScenarios: [], matchNo: 0 };
    rooms.set(room.code, room);
    const player = addPlayer(room, nick, socket);
    room.hostId = player.id;
    sysChat(room, `${nick} created room ${room.code}.`);
    broadcast(room);
    return { code: room.code, token: player.token, chat: room.chat };
  });

  on(socket, 'room:join', (p) => {
    const nick = validNick(p.nick);
    const code = clean(p.code, 10).toUpperCase();
    const room = rooms.get(code);
    if (!room) throw new GameError(`Room "${code || '?'}" was not found. Check the code.`);
    if (room.phase !== 'lobby' && room.phase !== 'final') throw new GameError('A match is in progress. Try again when it finishes.');
    if (room.players.size >= CFG.MAX_PLAYERS) throw new GameError(`Room is full (${CFG.MAX_PLAYERS} players max).`);
    if ([...room.players.values()].some((x) => x.nick.toLowerCase() === nick.toLowerCase())) throw new GameError('That nickname is taken in this room.');
    leaveCurrent(socket);
    const player = addPlayer(room, nick, socket);
    sysChat(room, `${nick} joined.`);
    broadcast(room);
    return { code: room.code, token: player.token, chat: room.chat };
  });

  on(socket, 'room:resume', (p) => {
    const room = rooms.get(clean(p.code, 10).toUpperCase());
    const player = room && [...room.players.values()].find((x) => typeof p.token === 'string' && x.token === p.token);
    if (!player) throw new GameError('Your previous session has expired. Please join again.');
    const old = player.socketId && player.socketId !== socket.id && io.sockets.sockets.get(player.socketId);
    if (old) { old.leave(room.code); old.data.roomCode = null; old.data.playerId = null; old.emit('session:replaced'); }
    const wasConnected = player.connected;
    attach(room, player, socket);
    if (!wasConnected) sysChat(room, `${player.nick} reconnected.`);
    if (!connectedPlayers(room).some((x) => x.id === room.hostId)) reassignHost(room);
    broadcast(room);
    return { code: room.code, token: player.token, chat: room.chat };
  });

  on(socket, 'room:leave', () => { leaveCurrent(socket); });

  on(socket, 'game:start', () => {
    const { room, player } = ctxOf(socket);
    requireHost(room, player);
    if (room.phase !== 'lobby' && room.phase !== 'final') throw new GameError('A match is already running. Use restart instead.');
    startMatch(room);
  });

  on(socket, 'game:restart', () => {
    const { room, player } = ctxOf(socket);
    requireHost(room, player);
    sysChat(room, `${player.nick} restarted the match.`);
    startMatch(room);
  });

  on(socket, 'game:next', () => {
    const { room, player } = ctxOf(socket);
    requireHost(room, player);
    if (room.phase !== 'reveal' || !room.nextFn) throw new GameError('You can only skip ahead from the reveal screen.');
    clearTimeout(room.timer);
    room.nextFn();
  });

  on(socket, 'round:propose', (p) => {
    const { room, player } = ctxOf(socket);
    if (room.phase !== 'proposing') throw new GameError('Proposals are closed.');
    requireParticipant(room, player);
    if (typeof p.text === 'string' && p.text.length > CFG.PROPOSAL_MAX) throw new GameError(`Proposals are limited to ${CFG.PROPOSAL_MAX} characters.`);
    const text = clean(p.text, CFG.PROPOSAL_MAX);
    if (text.length < CFG.PROPOSAL_MIN) throw new GameError(`Proposals need at least ${CFG.PROPOSAL_MIN} characters.`);
    const rd = room.rd;
    const existing = rd.proposals.get(player.id);
    if (existing) existing.text = text;
    else { const prop = { id: rid(5), owner: player.id, text, seq: rd.submitSeq++ }; rd.proposals.set(player.id, prop); rd.propById.set(prop.id, prop); }
    broadcast(room);
    checkProgress(room);
  });

  on(socket, 'round:vote', (p) => {
    const { room, player } = ctxOf(socket);
    if (room.phase !== 'voting') throw new GameError('Voting is not open.');
    requireParticipant(room, player);
    const rd = room.rd;
    if (rd.votes.has(player.id)) throw new GameError('You have already voted this round.');
    const prop = typeof p.proposalId === 'string' && rd.ballot.includes(p.proposalId) ? rd.propById.get(p.proposalId) : null;
    if (!prop) throw new GameError('That proposal does not exist.');
    if (prop.owner === player.id) throw new GameError("You can't vote for your own proposal.");
    rd.votes.set(player.id, prop.id);
    broadcast(room);
    checkProgress(room);
  });

  on(socket, 'chat:send', (p) => {
    const { room, player } = ctxOf(socket);
    if (typeof p.text === 'string' && p.text.length > CFG.CHAT_MAX) throw new GameError(`Messages are limited to ${CFG.CHAT_MAX} characters.`);
    const text = clean(p.text, CFG.CHAT_MAX);
    if (!text) throw new GameError('Message is empty.');
    const now = Date.now();
    player.chatTimes = player.chatTimes.filter((t) => now - t < CFG.CHAT_RATE_WINDOW_MS);
    if (player.chatTimes.length >= CFG.CHAT_RATE_COUNT) throw new GameError(`Slow down! Max ${CFG.CHAT_RATE_COUNT} messages every ${CFG.CHAT_RATE_WINDOW_MS / 1000} seconds.`);
    player.chatTimes.push(now);
    const rd = room.rd;
    if (rd && (room.phase === 'proposing' || room.phase === 'voting') && rd.objectives.has(player.id)) {
      if (!rd.chats.has(player.id)) rd.chats.set(player.id, []);
      rd.chats.get(player.id).push(text);
    }
    pushChat(room, { id: rid(4), ts: now, from: player.id, nick: player.nick, text });
  });

  socket.on('disconnect', () => {
    const room = rooms.get(socket.data.roomCode);
    const player = room && room.players.get(socket.data.playerId);
    if (!player || player.socketId !== socket.id) return;
    player.connected = false;
    sysChat(room, `${player.nick} disconnected (has ${CFG.GRACE_MS / 1000}s to reconnect).`);
    if (room.hostId === player.id) reassignHost(room);
    player.removeTimer = setTimeout(() => removePlayer(room, player.id, 'timed out'), CFG.GRACE_MS);
    broadcast(room);
    checkProgress(room);
  });
});

if (require.main === module) {
  server.listen(CFG.PORT, () => console.log(`CHAOS CONTRACTS running at http://localhost:${CFG.PORT}`));
}
module.exports = { server, rooms, CFG };
