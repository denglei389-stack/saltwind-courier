# Saltwind Courier

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/denglei389-stack/saltwind-courier/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/denglei389-stack/saltwind-courier/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

Mail by floatplane across a bright coastal archipelago. You fly a
red-and-cream floatplane, SC-7, delivering mail sacks to island
villages: thread the glowing approach gate offshore of each island,
drop the sack onto the target barge (mind the wind — the green reticle
predicts the splash), then bring her home and land on the buoyed water
runway for a graded finish.

A complete, original flight game in plain Canvas 2D with a hand-rolled
3D projection: shaded heightfield islands, villages, lighthouse,
boats, gulls and clouds; chase and cockpit views with lit gauges;
synthesized engine/wind/splash audio. No libraries, no assets, no
network — every file the game loads lives under `game/`.

## Play

Serve the `game/` folder with any static server, or:

```sh
node serve.ts        # http://localhost:8080
```

Three routes: **Morning Post** (3 islands, kind breeze),
**Crosswind Run** (5 islands), **Storm Ledger** (6 islands, gusting
wind, tight fuel). Refuel by taxiing to the home dock.

## Controls

| Key | Action |
|---|---|
| Enter | start / restart |
| 1 / 2 / 3 | choose route (title screen) |
| W / ↑, S / ↓ | push nose down / pull up (stick sense) |
| A D / ← → | bank — bank makes the turn; steer on water |
| Shift / R, Ctrl / F | throttle up / down |
| Space / click | drop the mail sack |
| C | chase ⇄ cockpit camera |
| Mouse drag | look around |
| P | pause |
| H | help |
| M | mute |
| T | back to title (after a route) |

Take off: throttle up on the water, then pull back (S) past ~56 knots.
Land slow, wings level, into the wind; hard arrivals bend the hull.
Stall, low fuel and hull warnings appear on the HUD and panel lamps.

## Layout

- `game/index.html`, `game/style.css` — page shell
- `game/src/world.js` — archipelago heightfield, scenery generation
- `game/src/flight.js` — flight model, cargo ballistics, landing grades
- `game/src/missions.js` — routes, objectives, scoring
- `game/src/render.js` — 3D projection, terrain/sea/objects rendering
- `game/src/aircraft.js` — chase floatplane and cockpit gauges
- `game/src/hud.js` — HUD tapes, compass, minimap, screens
- `game/src/audio.js` — Web Audio synthesized sound
- `game/src/main.js` — state, input, loop, screenshot poses
- `test/` — Node tests for the pure flight/world/mission logic
- `main.ts` — make.fun entry program (copies `game/` + `screenshots/`
  to the output dir and writes `dossier.json`)
- `vendor/makefun-game.ts` — kit library, unchanged
- `shots.json` — deterministic screenshot poses (`?shot=1..4&seed=1220`)

## Tests

```sh
node --test test/flight.test.mjs
```

## License

MIT — see `LICENSE`.
