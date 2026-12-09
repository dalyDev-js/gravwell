# Gravwell

A one-touch gravity slingshot game. Pull back, let go, and curve a comet around planets into the wormhole.

- **30 sectors** that get harder: more planets, orbiting moons, teal pulsars that push, black holes that pull hard, and a shorter aim preview.
- **Daily Orbit**: a new seeded sky every day, with a shareable result.
- Grab all three stardust in one flight for three stars.
- Arcade scoring: close calls, slingshots around planets, hole-in-one bonus, and a HI-SCORE on the title screen.
- Vector-arcade look: wireframe planets on a gravity-warped grid, CRT scanlines, pixel type.
- An ethereal orchestral soundtrack with soft chime and bell effects, all CC0 (see [CREDITS.md](CREDITS.md)). Tracks stream and cross-fade between menu and sectors.

## How the levels work

Every level is generated from a seed in a Web Worker. The generator places bodies, then brute-forces the launch space
with the same deterministic physics step the game uses (velocity Verlet at 120 Hz). It keeps only skies whose share of
winning shots fits the sector's difficulty, and lays the stardust along a forgiving winning path, so every level is
guaranteed solvable with three stars.

## Stack

- Vue 3.6 **Vapor mode** (`<script setup vapor>`, `createVaporApp`), no virtual DOM
- Vite 8, TypeScript, Canvas 2D
- View Transitions API, Web Share API, Vibration API, Web Audio (sample playback, synced music layers)
- Installable PWA via `vite-plugin-pwa`

## Controls

Press anywhere, drag back, release. Keyboard: arrows aim (Shift for fine), Space launches, R resets, Esc for the menu.

## Credits

Orchestral soundtrack by Tsorthan Grove, vitalezzz and nene; sound effects by several OpenGameArt artists. All CC0. Full list in [CREDITS.md](CREDITS.md).

## Develop

```bash
npm install
npm run dev
npm run build
```

---

built by [eldaly.me](https://eldaly.me)
