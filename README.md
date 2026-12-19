# Little Chess Table

A calm wooden chess table for kids and grown-ups, built for an iPad or desktop browser.

## What is inside

- **Local Stockfish 19 Lite (WebAssembly):** runs offline inside the browser in two Web Workers (opponent + analyst), with `chess.js` for rules.
- **Five adaptive levels (White vs. Black):** Levels 1 to 3 use a custom beginner-friendly move chooser on top of Stockfish scores (including occasional open pieces on Levels 1–2); Levels 4 and 5 use Stockfish's Elo limit (1500 and 1900).
- **Ollie the chess teacher:** tap **Ask Ollie** for three plain question tiles (*"What do I do now?"*, *"Why did Black go there?"*, *"Is my piece safe?"*) plus an **Ask Ollie anything** chat box. *"What do I do now?"* suggests real moves in one tap with arrows, a chess concept badge (*Develop*, *Center*, *Castle*, *Fork*, *Pin*, *Chase the queen*, *Defend*, etc.), and a clear explanation of why the move works. Voice is **off by default** with a speaker toggle right on Ollie's card. When `OPENAI_API_KEY` is configured on the host, `/api/coach` (`gpt-6-luna` for tiles, `gpt-6.1-terra` for free-form chat) and `/api/speak` (`gpt-4o-mini-tts`) power natural coaching and voice; without a server key, everything falls back cleanly to verified offline coaching.
- **Look-closer nudge, Chess notebook & Best move replay:** gently points out hanging pieces with an arrow (*"Try another square"* or *"Play it anyway"*), collects **Chess stamps** when you play real chess concepts unprompted, celebrates six secret moves, offers 5-puzzle practice drills, and replays your best move at the end of a game.
- **Play a friend, with or without Ollie:** pick **A friend** on the start card and two people take turns on one screen. Ollie is off unless you turn on *Ollie helps my side*, and then he helps only the side you picked. *Ollie coaches* in Settings switches him off against the computer too, and *Flip each turn* turns the board to face whoever moves next.
- **Grown-Up mode:** tap the wooden knob in the top-right corner to set an optional player name (or pass `?name=...` in the URL), change opponent strength, or switch to Grown-Up mode with an eval bar, opening notes, and move notation.

## Local development

```bash
npm install
npm run dev
```

## Build & tests

```bash
npm run typecheck
npm test
npm run build
```

## License

GPL-3.0-only (matching Stockfish).
