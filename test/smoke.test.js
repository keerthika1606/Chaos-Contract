'use strict';
// End-to-end test: 3+ socket clients play a full match against a real server process.
const { spawn } = require('child_process');
const path = require('path');
const assert = require('assert');
const { io } = require('socket.io-client');

const PORT = 3999;
const URL = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function client() {
  const s = io(URL, { transports: ['websocket'], forceNew: true, reconnection: false });
  s.state = null;
  s.on('state', (st) => { s.state = st; });
  s.call = (ev, data) => new Promise((res) => s.emit(ev, data || {}, res));
  return new Promise((res) => s.on('connect', () => res(s)));
}
async function waitFor(fn, label, ms = 6000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await sleep(30); }
  throw new Error('Timed out waiting for: ' + label);
}

(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT, PROPOSE_SECONDS: 3, VOTE_SECONDS: 3, REVEAL_SECONDS: 1, RECONNECT_GRACE_SECONDS: 2 }, stdio: ['ignore', 'pipe', 'inherit']
  });
  await new Promise((r) => srv.stdout.on('data', (d) => d.toString().includes('running') && r()));
  let passed = 0; const ok = (m) => { passed++; console.log('  ✓', m); };
  try {
    const [A, B, C, D] = await Promise.all([client(), client(), client(), client()]);
    const bad = await A.call('room:create', { nick: '' });
    assert.strictEqual(bad.ok, false); ok('empty nickname rejected');
    const created = await A.call('room:create', { nick: 'Alice' });
    assert.ok(created.ok && /^[A-Z0-9]{5}$/.test(created.code)); ok('room created: ' + created.code);
    const code = created.code;
    assert.strictEqual((await B.call('room:join', { nick: 'Bob', code: 'ZZZZZ' })).ok, false); ok('unknown room code rejected');
    assert.ok((await B.call('room:join', { nick: 'Bob', code: code.toLowerCase() })).ok);
    assert.strictEqual((await D.call('room:join', { nick: 'bob', code })).ok, false); ok('duplicate nickname rejected');
    assert.strictEqual((await A.call('game:start')).ok, false); ok('cannot start with only 2 players');
    const cJoin = await C.call('room:join', { nick: 'Cara', code });
    assert.ok(cJoin.ok);
    assert.strictEqual((await B.call('game:start')).error, 'Only the host can do that.'); ok('non-host cannot start');
    assert.strictEqual((await D.call('round:vote', { proposalId: 'x' })).ok, false); ok('non-member action rejected');

    assert.ok((await A.call('game:start')).ok);
    const P = [A, B, C];
    await waitFor(() => P.every((s) => s.state && s.state.phase === 'proposing' && s.state.objective), 'proposing');
    ok('match started, everyone has a secret objective');
    for (const s of P) {
      const json = JSON.stringify(s.state);
      for (const o of P) if (o !== s) assert.ok(!json.includes(o.state.objective.text), 'objective leaked');
    }
    ok('no client receives another player\'s objective');
    assert.strictEqual((await A.call('round:vote', { proposalId: 'x' })).ok, false); ok('voting during proposing rejected');
    assert.strictEqual((await A.call('round:propose', { text: 'x'.repeat(500) })).ok, false); ok('over-long proposal rejected');

    // Chat limits
    assert.strictEqual((await B.call('chat:send', { text: 'y'.repeat(201) })).ok, false); ok('over-long chat rejected');
    for (let i = 0; i < 5; i++) assert.ok((await B.call('chat:send', { text: 'objection Alice?' })).ok);
    const limited = await B.call('chat:send', { text: 'spam' });
    assert.ok(!limited.ok && /Slow down/.test(limited.error)); ok('chat rate limit enforced');

    assert.ok((await A.call('round:propose', { text: 'Hire a llama with a spreadsheet' })).ok);
    assert.ok((await B.call('round:propose', { text: 'Build a volcano of glitter 123' })).ok);
    assert.ok((await C.call('round:propose', { text: 'zap it with a pizza laser?' })).ok);
    await waitFor(() => P.every((s) => s.state.phase === 'voting'), 'voting');
    ok('phase advanced early once all proposals were in');
    const ballot = A.state.ballot;
    assert.strictEqual(ballot.length, 3);
    assert.ok(!JSON.stringify(A.state).includes('"owner"')); ok('ballot is anonymous');
    const mine = A.state.ballot.find((b) => b.mine);
    assert.strictEqual((await A.call('round:vote', { proposalId: mine.id })).ok, false); ok('self-vote rejected');
    const choice = (s) => s.state.ballot.find((b) => !b.mine).id;
    assert.ok((await A.call('round:vote', { proposalId: choice(A) })).ok);
    const dup = await A.call('round:vote', { proposalId: choice(A) });
    assert.ok(!dup.ok && /already voted/.test(dup.error)); ok('duplicate vote rejected');
    assert.strictEqual(B.state.results, null); ok('votes hidden until reveal');
    await B.call('round:vote', { proposalId: choice(B) });
    await C.call('round:vote', { proposalId: choice(C) });
    await waitFor(() => P.every((s) => s.state.phase === 'reveal'), 'reveal');
    const r = A.state.results;
    assert.strictEqual(r.proposals.reduce((n, p) => n + p.votes, 0), 3);
    assert.strictEqual(r.objectives.length, 3);
    const total = A.state.players.reduce((n, p) => n + p.score, 0);
    assert.strictEqual(total, r.objectives.reduce((n, o) => n + o.total, 0)); ok('server scores = 100/vote + objective points (total ' + total + ')');
    for (const o of r.objectives) assert.strictEqual(o.voteGain, 100 * (r.proposals.find((p) => p.ownerNick === o.nick)?.votes || 0));
    ok('vote points verified per player');

    assert.strictEqual((await B.call('game:next')).ok, false); ok('non-host cannot skip');
    // Rounds 2 & 3: nobody acts; timers expire and match finishes.
    await waitFor(() => A.state.phase === 'proposing' && A.state.round === 2, 'round 2');
    ok('round 2 started automatically');
    await waitFor(() => A.state.phase === 'final', 'final', 20000);
    assert.strictEqual(A.state.round, 3); ok('three rounds played, final screen reached');

    // Reconnection
    const token = cJoin.token; C.disconnect();
    await waitFor(() => A.state.players.find((p) => p.nick === 'Cara' && !p.connected), 'cara offline');
    const C2 = await client();
    assert.ok((await C2.call('room:resume', { code, token })).ok);
    await waitFor(() => A.state.players.find((p) => p.nick === 'Cara').connected, 'cara back');
    ok('player reconnects with session token');
    assert.strictEqual((await D.call('room:resume', { code, token: 'forged' })).ok, false); ok('forged session rejected');

    // Rematch
    const first = A.state.scenario.id;
    assert.ok((await A.call('game:start')).ok);
    await waitFor(() => A.state.phase === 'proposing' && A.state.round === 1, 'rematch');
    assert.ok(A.state.players.every((p) => p.score === 0)); ok('rematch resets scores with fresh round 1 (' + first + ' -> ' + A.state.scenario.id + ')');

    // Host departure
    A.disconnect();
    await waitFor(() => B.state.hostId !== B.state.players.find((p) => p.nick === 'Alice').id, 'host transfer');
    ok('host transferred to ' + B.state.players.find((p) => p.id === B.state.hostId).nick + ' when host left');
    await waitFor(() => !B.state.players.some((p) => p.nick === 'Alice'), 'alice removed', 5000);
    ok('disconnected player removed after grace period');

    console.log(`\nAll ${passed} checks passed.`);
    [B, C2, D].forEach((s) => s.disconnect());
  } catch (e) {
    console.error('\nFAILED:', e.message); process.exitCode = 1;
  } finally { srv.kill(); }
})();
