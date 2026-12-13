# CHAOS CONTRACTS

A browser-based, real-time multiplayer party game (3–8 players). Every round has one shared absurd scenario. Each player writes a proposal and gets a **secret objective**. Then everyone votes anonymously. Votes are revealed at the same time, and the server checks every objective and scores it.

## Setup & run

Requires **Node.js 18+**.

```bash
npm install
npm start            # http://localhost:3000
```

Open the URL in 3+ browser tabs or windows. Each tab is a separate player, because the session is stored per tab. Enter a nickname and create a room, then join from the other tabs with the 5-letter code or the invite link.

To play over a LAN, other devices open `http://<your-ip>:3000`.

### Configuration (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | 3000 | HTTP port |
| `PROPOSE_SECONDS` | 60 | proposal phase length |
| `VOTE_SECONDS` | 30 | voting phase length |
| `REVEAL_SECONDS` | 20 | reveal screen before the next round |
| `RECONNECT_GRACE_SECONDS` | 60 | how long a disconnected player keeps their seat |

`npm run dev` uses shorter timers.

### Tests

```bash
npm test
```

This starts a real server with short timers and connects 4 socket clients. It plays a full 3-round match and runs 28 checks: no objective leaks, an anonymous ballot, duplicate and self-vote rejection, phase guards, host-only actions, chat length and rate limits, score verification, reconnect, forged-session rejection, rematch, and host transfer.

## How a match works

1. **Lobby**: the host starts once 3 or more players are online.
2. **Proposing**: you see the scenario and your secret objective, and write a proposal (3–160 chars). You can edit it until time runs out. The phase ends early when everyone has submitted.
3. **Voting**: proposals are shuffled and anonymous. You get one vote, and you can't vote for your own. Votes are hidden until the timer ends or everyone has voted.
4. **Reveal**: you see all votes, who voted for what, each player's objective with ✓/✗, the points, and the leaderboard. The host can skip ahead.
5. After 3 rounds the **final** screen shows the winner. The host can start a **rematch** with new scenarios and objectives. The host can also restart at any time.

**Scoring:** 100 points per vote received, plus the objective's points (100–250) if it was completed.

## File structure

```
server.js            Express static server + Socket.IO game server (all game rules)
data/scenarios.js    18 original scenarios
data/objectives.js   32 measurable objectives, each with a server-side check(ctx)
public/index.html    Single-page UI shell
public/client.js     Client: socket events, rendering (textContent only), timers, reconnect
public/style.css     Responsive styles
test/smoke.test.js   End-to-end multi-client test
```

## Security & validation (server-side)

- State is sent **per player**. Each client only receives its own objective. The ballot never includes who wrote each proposal.
- Every action checks room membership, the current phase, host rights, and whether the player is in the current round.
- One vote per player, no self-votes, and only proposals on the ballot can be voted for.
- Text inputs are cleaned: control and bidi characters are stripped and length limits apply (nickname 16, proposal 160, chat 200). The client renders text with `textContent` only, never `innerHTML`.
- Chat rate limit: 5 messages per 5 seconds per player. Socket payloads are capped at 16 KB.

## Connection handling

- Socket.IO reconnects automatically. The client stores `{room, token}` in `sessionStorage` and resumes its seat on reconnect or page reload.
- Disconnected players keep their seat for the grace period and don't block phases from advancing early.
- If the host disconnects or leaves, the host role passes to the next connected player. Empty rooms are deleted.
- Opening the same session in a second tab takes over the seat, and the old tab is told.
- Errors are shown as clear messages, for example: room not found, room full, name taken, match in progress, or not your turn.

## Known limitations

- Rooms are stored in memory. Restarting the server ends all games, and it can only run as one server process.
- Players can't join a match in progress. They can join in the lobby or on the final screen. Someone who reconnects mid-round keeps playing.
- There are no accounts. Nicknames are unique only within a room.
- Some objectives are easy to finish on purpose. Several clash with others, which is part of the bluffing.
- Chat moderation covers only length and rate. There is no profanity filter.
