# 1AM League


![1AM League scoreboard](screenshot.png)

A phone-first, silent, dark-mode two-player competitive game platform built for late-night calls. Seven nights of short game blocks, wagers, power-ups, a forfeit wheel, and a running season scoreboard.

Live demo: https://thisisshashwat.github.io/gfapp/

## What is in this repo

- **Server game engines (`server/games/`)**: All five games are implemented as pure state machines with leak-proof per-seat views, single-deadline pause support, and deterministic seeded RNG:
  - `knowme.js` (Know Me with 1 to 3 point wagers)
  - `trivia.js` (Trivia Buzzer with speed bonuses and wrong-answer lockouts)
  - `ttol.js` (Two Truths One Lie with shared shuffled card order)
  - `secretword.js` (Secret Word Duel, Wordle-style simultaneous race)
  - `quickdraw.js` (Quick Draw reflex tiebreaker: signal, odd-one-out, and typing draws)
- **Platform modules (`server/`)**: Game registry (`games/index.js`), content loader (`content.js`), 7-night schedule (`schedule.js`), power-ups (`powerups.js`), seats/PIN join logic (`seats.js`), season totals (`season.js`), and forfeit wheel (`forfeits.js`).
- **Content banks (`server/content/`)**: Question and theme JSON pools across four heat tiers (Know Me, Two Truths One Lie, Secret Word, forfeits/prizes, and eight trivia categories).
- **Unit tests (`test/games/`)**: Built with `node:test` and `node:assert/strict`. All 71 tests pass.
- **Browser client (`public/`)**: Dark neon theme, shared shell helpers, Know Me and Trivia Buzzer client views, and a static browser demo.

## What is simulated or incomplete

- The GitHub Pages demo runs completely in the browser against a simulated `Bot B` using safe sample questions (`public/demo/`). Scores persist in `localStorage`.
- `server/index.js` (the Express + Socket.IO server entrypoint referenced in `package.json`) is not yet implemented, so live two-device multiplayer is not active yet.
- Client views for Two Truths One Lie, Secret Word Duel, and Quick Draw are not yet built; those three exist as tested server engines only.

## Run locally

Requires Node.js 20+.

```bash
npm install
npm test
```

To preview the static browser demo:

```bash
npx serve public
```

Or with Python:

```bash
python -m http.server 8000 --directory public
```

Then open `http://localhost:8000`.
