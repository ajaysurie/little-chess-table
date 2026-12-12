# Little Chess Table

A calm wooden chess table for kids and grown-ups, built for an iPad or desktop browser.

## What is inside

- **Local Stockfish 19 Lite (WebAssembly):** runs offline inside the browser in two Web Workers (opponent + analyst), with `chess.js` for rules.
- **Five adaptive opponents:** Sleepy Cub, Curious Fox, Steady Badger, Sharp Hawk, and Wise Owl. Levels 1 to 3 use a custom kid-friendly move chooser on top of Stockfish scores (including occasional gift moves on Sleepy Cub); Levels 4 and 5 use Stockfish's Elo limit (1500 and 1900).
- **Ollie the coach:** tap **Ask Ollie** for four plain question tiles (*"Is my piece safe?"*, *"Give me a hint"*, *"Why did Cub go there?"*, *"What can I take?"*), or turn on the microphone in Grown-Up Corner to hold and talk. Optionally plug in an Anthropic, OpenAI, or Gemini key in Grown-Up Corner for live AI replies beyond the built-in offline coach lines.
- **Look-closer nudge & Practice mode:** gently points out hanging pieces with an arrow (*"Try another square"* or *"Play it anyway"*), celebrates six secret moves (castling, en passant, promotion, fork, pin, discovered check), and offers 5-puzzle practice drills.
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
