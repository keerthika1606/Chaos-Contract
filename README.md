# 🎭 Chaos Contracts
Want to jump straight into the chaos?
[🎮 Play Chaos Contracts](https://chaos-contract.onrender.com)
No installation required. Open the link, create a room, invite your friends, and play!

**Ridiculous situations. Secret objectives. Questionable strategies.**

**Ridiculous situations. Secret objectives. Questionable strategies.**

What happens when a group of friends is given an absurd problem, a secret mission, and one chance to convince everyone that their idea is brilliant?

That's **Chaos Contracts**.

Chaos Contracts is a real time multiplayer party game for **3–8 players**. Every round brings a shared, ridiculous scenario. Each player writes a proposal, secretly tries to complete an objective, and votes on everyone else's ideas.

The catch? Nobody knows what anyone else is secretly trying to achieve.

Think you've figured out the game? Your friends probably have other plans.

---

## 🎮 How to Play

Every match follows four simple stages:

### 1. The Lobby
Gather 3–8 players. One person creates a room and shares the five-letter room code or invite link. Everyone joins with a nickname.

### 2. Make Your Proposal
Everyone gets the same absurd scenario, but a different secret objective. Write a convincing, creative, or completely ridiculous proposal before time runs out.

### 3. Vote Anonymously
All proposals are shuffled and displayed without revealing their authors. Vote for the proposal you think deserves to win. You cannot vote for yourself.

### 4. Reveal the Chaos
Votes are revealed together. Discover who voted for whom, which secret objectives were completed, and how the leaderboard changes.

After three rounds, the player with the highest score wins!

---

## 🔄 A Round at a Glance

```mermaid
flowchart TD
    A["🏠 Lobby"] --> B["🎲 Shared Scenario"]
    B --> C["🤫 Secret Objectives"]
    C --> D["✍️ Write Proposals"]
    D --> E["🗳️ Anonymous Voting"]
    E --> F["🔍 Reveal Votes"]
    F --> G["⭐ Check Objectives & Scores"]
    G --> H{"More Rounds?"}
    H -->|Yes| B
    H -->|No| I["🏆 Final Leaderboard"]
```

## ⭐ Scoring System

Creativity might win you votes, but completing your secret objective can make all the difference.

| Achievement | Points |
|---|---:|
| Each vote received | 100 |
| Secret objective completed | 100–250 |

Your objective is checked by the server, so players cannot simply claim they completed it.

The final leaderboard keeps track of everyone's score across all three rounds.

---

## ✨ Features

- **Real-time multiplayer:** Play with 3–8 people in the same room.
- **Absurd scenarios:** Everyone responds to the same unusual situation.
- **Secret objectives:** Every player has a different hidden challenge.
- **Anonymous voting:** Proposals are shuffled before voting.
- **Simultaneous reveal:** Votes stay hidden until the voting phase ends.
- **Live scoring:** The server checks objectives and calculates points.
- **In-game chat:** Talk, react, and question your friends' decisions.
- **Room invitations:** Share a five-letter room code or invite link.
- **Automatic reconnection:** Return to your seat after a temporary disconnection.
- **Rematches:** Play another match with new scenarios and objectives.
- **Responsive interface:** Designed to work across desktop and mobile screens.

---

## 🧠 What Makes It Interesting?

The secret objectives are where things get unpredictable.

You might be asked to:
- Get exactly one vote.
- Make a proposal containing a particular word.
- Vote for the proposal with the fewest words.
- Submit first or be the last person to submit.
- Get the most votes in a round.
- Include a question mark or use exactly seven words.

Some objectives reward clever writing. Others reward strategic voting or suspiciously enthusiastic participation.

And sometimes, two players are unknowingly trying to accomplish completely different things.

That's the fun of it.

---

## 🏗️ How It Works

Chaos Contracts uses a client-server architecture. The server manages the game state, validates player actions, handles voting, checks secret objectives, and calculates scores.

The browser handles the interface and communicates with the server through Socket.IO.

```mermaid
flowchart TB
    subgraph Players["Players' Browsers"]
        P1["Player 1"]
        P2["Player 2"]
        P3["Player 3"]
        P4["Player 4"]
    end

    S["Socket.IO Connections"]
    SERVER["Node.js + Express + Socket.IO Server"]
    GAME["Game State & Round Logic"]
    DATA["Scenarios & Secret Objectives"]

    P1 --> S
    P2 --> S
    P3 --> S
    P4 --> S

    S <--> SERVER
    SERVER <--> GAME
    GAME <--> DATA
```

### Technology Stack

| Technology | Purpose |
|---|---|
| HTML | Game interface structure |
| CSS | Responsive styling |
| JavaScript | Client-side interactions |
| Node.js | Server runtime |
| Express.js | HTTP server and static file serving |
| Socket.IO | Real-time multiplayer communication |
| JavaScript modules | Scenarios and secret objective definitions |

---

## 📁 Project Structure

```text
chaos-contracts/
│
├── data/
│   ├── scenarios.js       # Game scenarios
│   └── objectives.js      # Secret objectives and checks
│
├── public/
│   ├── index.html         # Game interface
│   ├── client.js          # Client-side game logic
│   └── style.css          # Game styling
│
├── test/
│   └── smoke.test.js      # Multiplayer integration tests
│
├── server.js              # Express + Socket.IO server
├── package.json
├── package-lock.json
├── README.md
└── .gitignore
```

---

## 🚀 Run It Locally

Want to try the game? Getting started is simple.

### Requirements

- Node.js 18 or later
- npm

### Installation

Clone the repository:

```bash
git clone https://github.com/YOUR_USERNAME/chaos-contracts.git
```

Move into the project directory:

```bash
cd chaos-contracts
```

Install dependencies:

```bash
npm install
```

Start the server:

```bash
npm start
```

Open the game:

```text
http://localhost:3000
```

### Play with Yourself (and a Few Browser Tabs)

You need at least three players to start a match.

1. Open the game in three or more separate browser tabs or windows.
2. Enter a different nickname in each tab.
3. Create a room in one tab.
4. Join the other tabs using the five-letter room code or invite link.
5. Start the match and let the chaos begin.

Each tab acts as a separate player because the game session is stored per tab.

### Playing Over a Local Network

Other devices on the same Wi-Fi network can join using your computer's local IP address:

```text
http://YOUR_LOCAL_IP:3000
```

---

## ⚙️ Configuration

The server supports the following environment variables:

| Variable | Default | Description |
|---|---:|---|
| `PORT` | 3000 | HTTP server port |
| `PROPOSE_SECONDS` | 60 | Proposal phase duration |
| `VOTE_SECONDS` | 30 | Voting phase duration |
| `REVEAL_SECONDS` | 20 | Reveal screen duration |
| `RECONNECT_GRACE_SECONDS` | 60 | Time allowed for a disconnected player to reconnect |

For faster local testing:

```bash
npm run dev
```

This uses shorter game timers.

---

## 🧪 Testing

The project includes an automated multiplayer smoke test.

Run it using:

```bash
npm test
```

The test starts a real server with shorter timers, connects four Socket.IO clients, and plays through a complete three-round match.

It performs **28 checks**, covering:

- Secret objective privacy.
- Anonymous voting.
- Duplicate vote rejection.
- Self-vote rejection.
- Game phase validation.
- Host-only actions.
- Chat length and rate limits.
- Server-side score verification.
- Player reconnection.
- Forged-session rejection.
- Rematches.
- Host transfer.

The goal is to make sure the game rules are enforced by the server, not just by the browser.

---

## 🔐 Security & Validation

A multiplayer game is only fun when players cannot easily manipulate the rules.

Chaos Contracts includes several server-side safeguards:

- Each player receives only their own secret objective.
- Proposal authors are hidden during voting.
- Votes are validated by the server.
- Players cannot vote for themselves or vote more than once.
- Actions are checked against room membership, game phase, and host permissions.
- Nicknames, proposals, and chat messages have length restrictions.
- Control and bidirectional text characters are stripped from user input.
- The client uses `textContent` rather than `innerHTML` to render user-generated text.
- Chat is limited to five messages per five seconds per player.
- Socket payloads are capped at 16 KB.

---

## 🔌 Connection Handling

Internet connections are not always reliable, so the game includes basic recovery mechanisms.

- Socket.IO reconnects automatically.
- Player room information and session tokens are stored in `sessionStorage`.
- Disconnected players retain their seats for the configured grace period.
- Reconnecting players can resume their existing seat.
- If the host disconnects or leaves, the host role transfers to another connected player.
- Empty rooms are automatically deleted.
- Opening the same session in another tab transfers the seat to the newer tab.

The game also displays understandable error messages for situations such as a full room, an unavailable room, duplicate nicknames, or an invalid action.

---

## ⚠️ Current Limitations

A few things are intentionally simple in the current version:

- Game rooms are stored in server memory. Restarting the server ends active matches.
- The server is designed to run as a single process.
- Players cannot join a match already in progress.
- There are no permanent player accounts.
- Nicknames are unique only within an individual room.
- Some secret objectives can conflict with each other by design.
- Chat has length and rate limits, but no profanity filter.

These are known limitations, not hidden surprises.

---

## 💡 The Idea Behind the Game

Chaos Contracts started with a simple idea: what if a party game rewarded not just good answers, but also the ability to secretly follow a completely different set of rules?

The result is a game about creativity, bluffing, strategy, and the occasional questionable decision.

Whether your proposal is genuinely brilliant or just contains the word *llama* in exactly the right place, there's a chance it might win.

**Play fair. Think weird. Trust nobody.**

---

## 👩‍💻 Created By

**Keerthika**



GitHub: [@keerthika1606](https://github.com/keerthika1606)

**Project:** Chaos Contracts

