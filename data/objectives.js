'use strict';
/*
 * Secret objectives. Each is verified on the server with check(ctx).
 * ctx fields (all computed server-side at the end of a round):
 *   nick, proposal (string|null), submitted, votesReceived, maxVotes,
 *   submitRank (0-based order of first submission, -1 if none), submitCount,
 *   myVote (proposal id|null), votedText, votedVotes, votedOwner,
 *   chats (array of chat texts sent this round), otherNicks,
 *   lastPlaceIds, leaderIds (other players, by score at round start)
 */
const has = (t, w) => !!t && t.toLowerCase().includes(w);
const letters = (t) => (t || '').replace(/[^a-zA-Z]/g, '');
const words = (t) => (t || '').trim().split(/\s+/).filter(Boolean);

module.exports = [
  // Proposal content
  { id: 'word-llama', points: 150, text: 'Include the word "llama" in your proposal.', check: (c) => has(c.proposal, 'llama') },
  { id: 'word-spreadsheet', points: 150, text: 'Include the word "spreadsheet" in your proposal.', check: (c) => has(c.proposal, 'spreadsheet') },
  { id: 'word-volcano', points: 150, text: 'Include the word "volcano" in your proposal.', check: (c) => has(c.proposal, 'volcano') },
  { id: 'word-glitter', points: 150, text: 'Include the word "glitter" in your proposal.', check: (c) => has(c.proposal, 'glitter') },
  { id: 'short-prop', points: 150, text: 'Submit a proposal shorter than 40 characters.', check: (c) => c.submitted && c.proposal.length < 40 },
  { id: 'long-prop', points: 150, text: 'Submit a proposal longer than 100 characters.', check: (c) => c.submitted && c.proposal.length > 100 },
  { id: 'has-digit', points: 100, text: 'Include at least one number (digit) in your proposal.', check: (c) => /\d/.test(c.proposal || '') },
  { id: 'ends-question', points: 150, text: 'End your proposal with a question mark.', check: (c) => (c.proposal || '').trim().endsWith('?') },
  { id: 'all-caps', points: 200, text: 'Write your proposal in ALL CAPS (at least 5 letters).', check: (c) => { const l = letters(c.proposal); return l.length >= 5 && l === l.toUpperCase(); } },
  { id: 'seven-words', points: 250, text: 'Write a proposal of exactly 7 words.', check: (c) => c.submitted && words(c.proposal).length === 7 },
  { id: 'no-letter-e', points: 250, text: 'Write a proposal of 15+ characters without the letter "e".', check: (c) => c.submitted && c.proposal.length >= 15 && !/e/i.test(c.proposal) },
  { id: 'nick-initial', points: 150, text: 'Start your proposal with the first letter of your nickname.', check: (c) => { const a = letters(c.nick)[0], b = letters(c.proposal)[0]; return !!a && !!b && a.toLowerCase() === b.toLowerCase(); } },
  { id: 'emoji', points: 100, text: 'Use at least one emoji in your proposal.', check: (c) => /\p{Extended_Pictographic}/u.test(c.proposal || '') },
  // Votes received
  { id: 'exactly-one-vote', points: 250, text: 'Receive exactly 1 vote for your proposal.', check: (c) => c.submitted && c.votesReceived === 1 },
  { id: 'zero-votes', points: 200, text: 'Submit a proposal that receives 0 votes.', check: (c) => c.submitted && c.votesReceived === 0 },
  { id: 'most-votes', points: 200, text: 'Receive the most votes this round (ties count).', check: (c) => c.submitted && c.votesReceived > 0 && c.votesReceived === c.maxVotes },
  { id: 'two-plus-votes', points: 200, text: 'Receive at least 2 votes.', check: (c) => c.votesReceived >= 2 },
  // How you vote
  { id: 'back-winner', points: 150, text: 'Vote for the proposal that ends up with the most votes.', check: (c) => !!c.myVote && c.votedVotes === c.maxVotes },
  { id: 'lone-voter', points: 250, text: 'Be the ONLY person to vote for the proposal you pick.', check: (c) => !!c.myVote && c.votedVotes === 1 },
  { id: 'follow-crowd', points: 150, text: 'Vote for a proposal that at least one other player also votes for.', check: (c) => !!c.myVote && c.votedVotes >= 2 },
  { id: 'vote-z', points: 200, text: 'Vote for a proposal that contains the letter "z".', check: (c) => /z/i.test(c.votedText || '') },
  { id: 'vote-shorter', points: 150, text: 'Vote for a proposal shorter than your own.', check: (c) => c.submitted && !!c.votedText && c.votedText.length < c.proposal.length },
  { id: 'vote-underdog', points: 200, minRound: 2, text: 'Vote for a proposal by a player in last place (at round start).', check: (c) => !!c.votedOwner && c.lastPlaceIds.includes(c.votedOwner) },
  { id: 'vote-leader', points: 150, minRound: 2, text: 'Vote for a proposal by the current leader (at round start).', check: (c) => !!c.votedOwner && c.leaderIds.includes(c.votedOwner) },
  // Chat behaviour (counted during proposing + voting)
  { id: 'chatty', points: 100, text: 'Send at least 3 chat messages this round.', check: (c) => c.chats.length >= 3 },
  { id: 'silent', points: 100, text: 'Send no chat messages at all this round.', check: (c) => c.chats.length === 0 },
  { id: 'name-drop', points: 150, text: "Mention another player's nickname in chat.", check: (c) => c.chats.some((m) => c.otherNicks.some((n) => m.toLowerCase().includes(n.toLowerCase()))) },
  { id: 'objection', points: 150, text: 'Say "objection" in chat.', check: (c) => c.chats.some((m) => has(m, 'objection')) },
  { id: 'chat-question', points: 100, text: 'Send a chat message that ends with a question mark.', check: (c) => c.chats.some((m) => m.trim().endsWith('?')) },
  { id: 'one-word', points: 150, text: 'Send a chat message that is exactly one word.', check: (c) => c.chats.some((m) => words(m).length === 1) },
  // Timing
  { id: 'first-submit', points: 150, text: 'Be the FIRST player to submit a proposal (2+ submissions needed).', check: (c) => c.submitRank === 0 && c.submitCount >= 2 },
  { id: 'last-submit', points: 200, text: 'Be the LAST player to submit a proposal (2+ submissions needed).', check: (c) => c.submitCount >= 2 && c.submitRank === c.submitCount - 1 },
  //chatgpt
  
  // Additional proposal challenges
  {
    id: 'starts-with-i',
    points: 100,
    text: 'Start your proposal with the word "I".',
    check: (c) => /^\s*I\b/i.test(c.proposal || '')
  },
  {
    id: 'because',
    points: 150,
    text: 'Use the word "because" in your proposal.',
    check: (c) => has(c.proposal, 'because')
  },
  {
    id: 'exclamation',
    points: 100,
    text: 'End your proposal with an exclamation mark.',
    check: (c) => (c.proposal || '').trim().endsWith('!')
  },
  {
    id: 'comma',
    points: 100,
    text: 'Use at least one comma in your proposal.',
    check: (c) => (c.proposal || '').includes(',')
  },
  {
    id: 'exactly-ten-words',
    points: 250,
    text: 'Write a proposal of exactly 10 words.',
    check: (c) => c.submitted && words(c.proposal).length === 10
  },
  {
    id: 'contains-why',
    points: 150,
    text: 'Include the word "why" in your proposal.',
    check: (c) => has(c.proposal, 'why')
  },
  {
    id: 'contains-animal',
    points: 150,
    text: 'Mention an animal in your proposal.',
    check: (c) => /\b(cat|dog|lion|tiger|elephant|monkey|penguin|duck|snake|rabbit)\b/i.test(c.proposal || '')
  },
  {
    id: 'contains-colour',
    points: 150,
    text: 'Include a colour in your proposal.',
    check: (c) => /\b(red|blue|green|yellow|purple|orange|pink|black|white)\b/i.test(c.proposal || '')
  },
  {
    id: 'three-exclamation',
    points: 200,
    text: 'Use at least three exclamation marks in your proposal.',
    check: (c) => ((c.proposal || '').match(/!/g) || []).length >= 3
  },
  {
    id: 'contains-number-word',
    points: 150,
    text: 'Spell out a number in your proposal.',
    check: (c) => /\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(c.proposal || '')
  },
  {
    id: 'contains-animal-noise',
    points: 200,
    text: 'Include the word "meow", "woof" or "quack" in your proposal.',
    check: (c) => /\b(meow|woof|quack)\b/i.test(c.proposal || '')
  },
  {
    id: 'contains-magic',
    points: 150,
    text: 'Include the word "magic" in your proposal.',
    check: (c) => has(c.proposal, 'magic')
  },

  // Additional voting challenges
  {
    id: 'three-votes',
    points: 300,
    text: 'Receive at least 3 votes for your proposal.',
    check: (c) => c.submitted && c.votesReceived >= 3
  },
  {
    id: 'vote-own',
    points: 200,
    text: 'Vote for your own proposal.',
    check: (c) => !!c.myVote && c.votedOwner === c.nick
  },
  {
    id: 'vote-long',
    points: 150,
    text: 'Vote for a proposal longer than 80 characters.',
    check: (c) => !!c.myVote && (c.votedText || '').length > 80
  },
  {
    id: 'vote-question',
    points: 150,
    text: 'Vote for a proposal ending with a question mark.',
    check: (c) => !!c.myVote && (c.votedText || '').trim().endsWith('?')
  },
  {
    id: 'vote-emoji',
    points: 150,
    text: 'Vote for a proposal containing an emoji.',
    check: (c) => !!c.myVote && /\p{Extended_Pictographic}/u.test(c.votedText || '')
  },

  // Additional chat challenges
  {
    id: 'exactly-two-chats',
    points: 200,
    text: 'Send exactly 2 chat messages this round.',
    check: (c) => c.chats.length === 2
  },
  {
    id: 'long-chat',
    points: 150,
    text: 'Send a chat message longer than 30 characters.',
    check: (c) => c.chats.some((m) => m.length > 30)
  },
  {
    id: 'chat-emoji',
    points: 100,
    text: 'Use an emoji in a chat message.',
    check: (c) => c.chats.some((m) => /\p{Extended_Pictographic}/u.test(m))
  },
  {
    id: 'chat-uppercase',
    points: 150,
    text: 'Send a chat message containing at least 5 uppercase letters.',
    check: (c) => c.chats.some((m) => (m.match(/[A-Z]/g) || []).length >= 5)
  },
  {
    id: 'chat-because',
    points: 150,
    text: 'Use the word "because" in chat.',
    check: (c) => c.chats.some((m) => has(m, 'because'))
  },
  {
    id: 'chat-laugh',
    points: 100,
    text: 'Send a chat message containing "haha", "lol" or "lmao".',
    check: (c) => c.chats.some((m) => /\b(haha|lol|lmao)\b/i.test(m))
  },

  // Additional submission challenges
  {
    id: 'middle-submit',
    points: 250,
    text: 'Submit your proposal neither first nor last.',
    check: (c) => c.submitCount >= 3 &&
      c.submitRank > 0 &&
      c.submitRank < c.submitCount - 1
  },
  {
    id: 'longest-proposal',
    points: 200,
    text: 'Submit the longest proposal this round.',
    check: (c) => c.submitted &&
      c.proposal.length >= 0 &&
      c.proposal.length === c.maxProposalLength
  }

];
