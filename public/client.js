(() => {
  'use strict';
  const socket = io();
  const SESSION_KEY = 'chaos-contracts-session'; // sessionStorage => each tab is its own player, survives reloads
  let state = null;
  let clockOffset = 0;
  let lastKey = '';

  const $ = (s) => document.querySelector(s);
  // DOM builder: all strings become text nodes (never innerHTML) => safe rendering of user text.
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else if (v !== false && v != null) el.setAttribute(k, v);
    }
    for (const c of kids.flat()) { if (c == null || c === false) continue; el.append(c instanceof Node ? c : document.createTextNode(String(c))); }
    return el;
  }
  const getSession = () => { try { return JSON.parse(sessionStorage.getItem(SESSION_KEY)); } catch { return null; } };
  const setSession = (s) => (s ? sessionStorage.setItem(SESSION_KEY, JSON.stringify(s)) : sessionStorage.removeItem(SESSION_KEY));

  function send(event, data) {
    return new Promise((resolve) => {
      if (!socket.connected) return resolve({ ok: false, error: 'Not connected to the server. Reconnecting…' });
      socket.timeout(8000).emit(event, data || {}, (err, res) => resolve(err ? { ok: false, error: 'The server did not respond. Check your connection.' } : res));
    });
  }
  function toast(msg, kind) {
    const t = h('div', { class: 'toast ' + (kind || '') }, msg);
    $('#toasts').append(t);
    setTimeout(() => t.remove(), 3500);
  }

  // ---------- home ----------
  const nickInput = $('#nick');
  nickInput.value = localStorage.getItem('chaos-contracts-nick') || '';
  async function enter(event, payload) {
    localStorage.setItem('chaos-contracts-nick', nickInput.value.trim());
    const res = await send(event, payload);
    if (!res.ok) return toast(res.error, 'error');
    setSession({ code: res.code, token: res.token });
    setChat(res.chat);
  }
  $('#create-btn').addEventListener('click', () => enter('room:create', { nick: nickInput.value }));
  $('#join-btn').addEventListener('click', () => enter('room:join', { nick: nickInput.value, code: $('#code').value }));
  $('#code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#join-btn').click(); });
  const params = new URLSearchParams(location.search);
  if (params.get('room')) $('#code').value = params.get('room').toUpperCase();

  $('#leave-btn').addEventListener('click', async () => {
    await send('room:leave');
    setSession(null); state = null; render();
  });

  // ---------- chat ----------
  function chatLine(m) {
    if (m.system) return h('div', { class: 'sys' }, m.text);
    return h('div', {}, h('span', { class: 'who' }, m.nick + ':'), m.text);
  }
  function setChat(list) { $('#chat-log').replaceChildren(...(list || []).map(chatLine)); scrollChat(); }
  function scrollChat() { const l = $('#chat-log'); l.scrollTop = l.scrollHeight; }
  $('#chat-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('#chat-input');
    const text = input.value.trim();
    if (!text) return;
    const res = await send('chat:send', { text });
    if (!res.ok) toast(res.error, 'error'); else input.value = '';
  });

  // ---------- socket events ----------
  socket.on('connect', async () => {
    $('#conn-banner').hidden = true;
    const s = getSession();
    if (s) {
      const res = await send('room:resume', s);
      if (!res.ok) { setSession(null); state = null; render(); toast(res.error, 'error'); }
      else setChat(res.chat);
    }
  });
  socket.on('disconnect', () => { $('#conn-banner').hidden = false; });
  socket.on('connect_error', () => { $('#conn-banner').hidden = false; });
  socket.on('session:replaced', () => { state = null; render(); toast('You opened this game in another tab.', 'error'); });
  socket.on('state', (s) => { state = s; clockOffset = s.serverNow - Date.now(); render(); });
  socket.on('chat:message', (m) => { const l = $('#chat-log'); const atBottom = l.scrollHeight - l.scrollTop - l.clientHeight < 40; l.append(chatLine(m)); while (l.children.length > 80) l.firstChild.remove(); if (atBottom) scrollChat(); });

  // ---------- rendering ----------
  const me = () => state.players.find((p) => p.id === state.you);
  const isHost = () => state.hostId === state.you;
  const PHASE_LABEL = { lobby: 'Lobby', proposing: 'Write proposals', voting: 'Secret vote', reveal: 'Reveal', final: 'Final results' };

  function render() {
    $('#home').hidden = !!state;
    $('#room').hidden = !state;
    if (!state) return;
    $('#room-code').textContent = state.code;
    $('#round-label').textContent = state.phase === 'lobby' ? 'Lobby' : `Round ${state.round}/${state.totalRounds} · ${PHASE_LABEL[state.phase]}`;
    renderHostActions();
    renderPlayers();
    renderMain();
    tick();
  }

  function renderHostActions() {
    const box = $('#host-actions');
    box.replaceChildren();
    if (!isHost() || state.phase === 'lobby') return;
    box.append(h('button', { class: 'btn small', onclick: async () => {
      if (!confirm('Restart the match with new scenarios and objectives?')) return;
      const r = await send('game:restart'); if (!r.ok) toast(r.error, 'error');
    } }, 'Restart match'));
  }

  function renderPlayers() {
    const sorted = [...state.players].sort((a, b) => b.score - a.score);
    $('#players').replaceChildren(...sorted.map((p) => {
      let status = null;
      if (state.phase === 'proposing' && p.participating) status = p.submitted ? h('span', { class: 'badge ok' }, 'ready') : h('span', { class: 'badge' }, 'writing');
      if (state.phase === 'voting' && p.participating) status = p.voted ? h('span', { class: 'badge ok' }, 'voted') : h('span', { class: 'badge' }, 'voting');
      return h('li', { class: (p.id === state.you ? 'me ' : '') + (p.connected ? '' : 'off') },
        h('span', { class: 'dot', title: p.connected ? 'online' : 'disconnected' }),
        h('span', { class: 'nick' }, p.nick, p.id === state.you ? ' (you)' : ''),
        p.isHost ? h('span', { class: 'badge host' }, 'host') : null,
        status,
        h('span', { class: 'score' }, p.score));
    }));
  }

  function renderMain() {
    const main = $('#main');
    const key = state.phase + ':' + state.round;
    const ta = $('#proposal-input');
    const draft = ta && key === lastKey ? { v: ta.value, f: document.activeElement === ta, s: ta.selectionStart } : null;
    const builders = { lobby, proposing, voting, reveal: results, final: results };
    main.replaceChildren(...[].concat(builders[state.phase]()));
    const nta = $('#proposal-input');
    if (nta && draft) { nta.value = draft.v; nta.dispatchEvent(new Event('input')); if (draft.f) { nta.focus(); nta.setSelectionRange(draft.s, draft.s); } }
    lastKey = key;
  }

  function lobby() {
    const online = state.players.filter((p) => p.connected).length;
    const enough = online >= state.limits.min;
    const link = `${location.origin}/?room=${state.code}`;
    return h('div', { class: 'panel' },
      h('h2', {}, 'Lobby'),
      h('p', {}, 'Share this room code with your friends:'),
      h('div', { class: 'code-big' }, state.code),
      h('p', { class: 'row' }, h('button', { class: 'btn small', onclick: () => navigator.clipboard?.writeText(link).then(() => toast('Invite link copied!')) }, 'Copy invite link')),
      h('p', {}, `${state.players.length}/${state.limits.max} players · ${enough ? 'ready to start!' : `need at least ${state.limits.min} online`}`),
      isHost()
        ? h('button', { class: 'btn primary big', disabled: !enough, onclick: async () => { const r = await send('game:start'); if (!r.ok) toast(r.error, 'error'); } }, 'Start match')
        : h('p', { class: 'hint' }, 'Waiting for the host to start the match…'));
  }

  const scenarioCard = () => h('div', { class: 'panel scenario' }, h('h3', {}, 'Scenario · ' + state.scenario.title), h('p', {}, state.scenario.text));
  const objectiveCard = () => state.objective
    ? h('div', { class: 'panel objective' }, h('div', { class: 'secret' }, `SECRET OBJECTIVE · +${state.objective.points} pts · only you can see this`), h('p', {}, state.objective.text))
    : h('div', { class: 'panel muted' }, 'You joined mid-round — you will get an objective next round.');
  function progress(field, verb) {
    const parts = state.players.filter((p) => p.participating);
    return h('p', { class: 'hint' }, `${parts.filter((p) => p[field]).length}/${parts.length} ${verb}`);
  }

  function proposing() {
    const out = [scenarioCard(), objectiveCard()];
    if (me().participating) {
      const ta = h('textarea', { id: 'proposal-input', maxlength: state.limits.proposal, rows: 3, placeholder: 'Pitch your plan to the group…' });
      ta.value = state.myProposal || '';
      const counter = h('span', { class: 'counter' });
      const upd = () => { counter.textContent = `${ta.value.length}/${state.limits.proposal}`; };
      ta.addEventListener('input', upd); upd();
      const had = !!state.myProposal;
      out.push(h('form', { class: 'panel', onsubmit: async (e) => {
        e.preventDefault();
        const r = await send('round:propose', { text: ta.value });
        if (!r.ok) toast(r.error, 'error'); else toast(had ? 'Proposal updated.' : 'Proposal submitted!');
      } }, h('h3', {}, 'Your proposal'), ta,
        h('div', { class: 'row form-row' }, counter, h('button', { class: 'btn primary', type: 'submit' }, had ? 'Update proposal' : 'Submit proposal'))));
    }
    out.push(progress('submitted', 'proposals in. Phase ends early when everyone submits.'));
    return out;
  }

  function voting() {
    const voted = !!state.myVote;
    const list = h('div', { class: 'ballot' }, state.ballot.map((b) => h('button', {
      class: 'btn' + (state.myVote === b.id ? ' chosen' : ''),
      disabled: b.mine || voted || !me().participating,
      onclick: async () => { const r = await send('round:vote', { proposalId: b.id }); if (!r.ok) toast(r.error, 'error'); else toast('Vote locked in. It stays secret until the reveal.'); }
    }, b.mine ? h('span', { class: 'mine-tag' }, 'your proposal') : null, b.text)));
    return [scenarioCard(), objectiveCard(),
      h('div', { class: 'panel' }, h('h3', {}, voted ? 'Vote locked in' : 'Pick the best proposal (anonymous)'), list),
      progress('voted', 'votes cast. Votes are revealed all at once.')];
  }

  function results() {
    const r = state.results;
    const out = [];
    const board = [...state.players].sort((a, b) => b.score - a.score);
    if (state.phase === 'final' && board[0]) {
      out.push(h('div', { class: 'panel winner' }, h('h3', {}, 'Winner'), h('div', { class: 'name' }, board[0].nick), h('p', {}, `${board[0].score} points`),
        isHost() ? h('button', { class: 'btn lime big', onclick: async () => { const x = await send('game:start'); if (!x.ok) toast(x.error, 'error'); } }, 'Rematch (new scenarios & objectives)')
          : h('p', { class: 'hint' }, 'Waiting for the host to start a rematch…')));
    }
    if (state.scenario) out.push(scenarioCard());
    if (r) {
      out.push(h('div', { class: 'panel' }, h('h3', {}, `Round ${r.round} votes`),
        r.skippedVote ? h('p', { class: 'hint' }, 'Not enough proposals were submitted, so there was no vote.') : null,
        r.proposals.map((p) => h('div', { class: 'result-prop' },
          h('span', { class: 'votes' }, p.votes), p.text,
          h('div', { class: 'meta' }, `by ${p.ownerNick} · votes from: ${p.voters.length ? p.voters.join(', ') : 'nobody'}`)))));
      out.push(h('div', { class: 'panel' }, h('h3', {}, 'Secret objectives revealed'),
        h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Player'), h('th', {}, 'Objective'), h('th', {}, 'Done'), h('th', {}, 'Points'))),
          h('tbody', {}, r.objectives.map((o) => h('tr', {},
            h('td', {}, o.nick), h('td', {}, o.objective),
            h('td', { class: o.completed ? 'yes' : 'no' }, o.completed ? `✓ +${o.objGain}` : '✗'),
            h('td', {}, `+${o.total}`, h('div', { class: 'hint' }, `${o.voteGain} from votes`))))))));
    }
    out.push(h('div', { class: 'panel' }, h('h3', {}, 'Leaderboard'),
      h('table', {}, h('tbody', {}, board.map((p, i) => h('tr', {}, h('td', {}, `#${i + 1}`), h('td', {}, p.nick), h('td', { class: 'score' }, p.score)))))));
    if (state.phase === 'reveal') {
      const last = state.round >= state.totalRounds;
      out.push(isHost()
        ? h('button', { class: 'btn primary big', onclick: async () => { const x = await send('game:next'); if (!x.ok) toast(x.error, 'error'); } }, last ? 'Show final results' : 'Next round now')
        : h('p', { class: 'hint' }, last ? 'Final results coming up…' : 'Next round starts automatically…'));
    }
    return out;
  }

  function tick() {
    const el = $('#timer');
    if (!state || !state.deadline) { el.textContent = ''; el.classList.remove('urgent'); return; }
    const left = Math.max(0, Math.ceil((state.deadline - (Date.now() + clockOffset)) / 1000));
    el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    el.classList.toggle('urgent', left <= 5);
  }
  setInterval(tick, 250);
  render();
})();
