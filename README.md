# Little Chess Table

A calm wooden chess table for kids and grown-ups, with an owl named Ollie who explains the moves. Made for an iPad, and works on phones and desktop browsers too.

**Play it: [chess.ajaysurie.com](https://chess.ajaysurie.com)**. It's free, with no account and no ads.

## What it does

- **Play the computer.** Six levels, from one that leaves pieces open on purpose to full-strength Stockfish.
- **Play a friend on the same screen.** Take turns on one device. The board can flip to face whoever moves next.
- **Ask Ollie.** Tap for *What do I do now?*, *Why did they go there?* or *Is my piece safe?*, or ask your own question by typing or talking. Ollie draws arrows on the board, names the idea (develop, castle, fork, pin) and can play the next few moves out for you.
- **A nudge before a mistake.** If a move leaves a piece hanging, Ollie shows why and lets you try again or play it anyway.
- **Things to learn and find.** Six guided openings, short practice puzzles, chess stamps, and six secret moves.
- **Kid and Grown-up modes.** Grown-up mode adds an evaluation bar, opening notes and move notation.
- **Turn Ollie off** whenever you just want to play.

## What it doesn't do

- No online play. Both players share one screen.
- No accounts and no syncing. Games and progress stay in one browser, and clearing its data erases them.
- No clocks, ratings or full game analysis. It's for learning, not tournament prep.
- English only.
- Ollie can be wrong. The chess facts come from Stockfish and the app's own checks, but AI wording can still miss.

## Where your data goes

The chess engine runs in your browser. These parts use the network:

- **Visit counts (chess.ajaysurie.com only).** The hosted site uses Vercel Web Analytics to count visits. It doesn't receive names, moves or questions. Copies you run yourself have it off unless you set `VITE_WEB_ANALYTICS=1` when building.
- **Ollie's AI answers (on by default).** Your question, recent questions and answers, and facts about the position go through the site's server to OpenAI. The player's name isn't added. Set the AI to *Off (offline only)* in Settings to use only the built-in answers.
- **Ollie's voice (off by default).** The line being spoken goes to OpenAI, including the player's name if you set one and the line uses it.
- **Talking to Ollie.** This uses your browser's speech recognition, which may send audio to the browser's maker.
- **Your own AI key (optional).** If you add one in Settings, it's stored unencrypted in that browser and used to call that provider directly.

## Run it yourself

You need Node 22.12 or newer.

```bash
npm install
npm run dev
```

That gives you the whole game with Ollie's built-in answers. No API key is needed.

For AI answers and the natural voice, deploy to a host that runs the functions in `api/` (it's set up for Vercel) and set these on the server:

| Variable | Needed? | Default |
| --- | --- | --- |
| `OPENAI_API_KEY` | Yes, for AI answers and voice | none |
| `OPENAI_COACH_MODEL` | No | `gpt-6-luna` |
| `OPENAI_CHAT_MODEL` | No | `gpt-6.1-terra` |
| `OPENAI_TTS_MODEL` | No | `gpt-4o-mini-tts` |
| `OPENAI_TTS_VOICE` | No | `sage` |
| `VITE_WEB_ANALYTICS` | No, `1` turns on Vercel visit counts at build time | off |

These endpoints are open to anyone who can reach your site, and you pay for the calls. The built-in limits are per visitor and approximate, so set a spending limit on the key.

## Tests

```bash
npm run typecheck
npm test
npm run build
npx playwright install chromium webkit   # first time only
npm run test:e2e                         # runs against the build
```

## How it's built

React, TypeScript and Vite. Stockfish 19 Lite runs as WebAssembly in web workers, and chess.js handles the rules.

| Folder | What's there |
| --- | --- |
| `src/chess` | Position facts, tactics and openings |
| `src/engine` | Stockfish and the six opponents |
| `src/coach` | Ollie: answers, hints, voice and AI providers |
| `src/game` | Game state and saving |
| `src/board`, `src/rail` | The board and everything beside it |
| `api` | Server functions for AI answers and voice |

## License

[GPL-3.0-only](LICENSE). It includes [Stockfish](https://github.com/official-stockfish/Stockfish) (GPL-3.0, through the [stockfish](https://www.npmjs.com/package/stockfish) package), [chess.js](https://github.com/jhlywa/chess.js) (BSD-2-Clause), the Fraunces and Andika fonts (OFL-1.1), and opening names from [lichess chess-openings](https://github.com/lichess-org/chess-openings) (CC0-1.0).
