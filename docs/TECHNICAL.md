# How it is built

`npm run build` puts the parts named in `src/page.html` together into one `index.html`, without `import` lines and the word `export`. The page loads three.js from the folder above. All names share one scope, and the build fails if two parts use the same one.

## The parts

| File | What it does |
| --- | --- |
| `src/physics.js` | How balls roll, bounce, ride the ramps and push each other, and how flippers turn |
| `src/table.js` | The rest of the game: sound, building the table and the four sceneries, the rules, input, drawing, the dot display and the side panel |
| `src/words.js` | All texts of this game |
| `src/page.html` | The page and its styles |

The repository also holds `mood-tnuom.html`, `scratch.html` and `voltwerk-original.html`. The build does not use them.

## The shared frame

`src/shared/` holds what the Game Vibes games by this author have in common.

| File | What it does |
| --- | --- |
| `kit.js` | What can be tested without a page: picking the language, joining sentences, colour contrast, the log book, lowering sharpness on a slow computer, lines for a screen reader, the gamepad |
| `binds.js` | Changing keys and gamepad buttons |
| `base.js` | The 3D renderer and camera, theme colours, saves, language, keys, gamepad, pointer and sound |
| `aid.js` | Options, the controls screen, screen readers, and what happens when something breaks |
| `effects.js` | Glow, music and slow motion |
| `loop.js` | Screens, rounds and the loop: keys, then the game's steps, then the picture |
| `log.js`, `words.js` | The log, and the texts every game shares |

## The physics

x runs across the table, z down it toward the player, y up. A free ball moves in two dimensions against line segments (`colliders`), bumpers and flippers. On a ramp it moves in one dimension along the rail. Each frame is split into 8 smaller steps. Walls and flippers grip the ball (`RUBBER`, `STEEL`), which bends its way and makes it spin. `between` draws it between two steps. `sensors` are spots that notice a ball passing.

## State and saves

The round is held in `g` and `balls`. A round is not saved: closing the game ends it.

Saves are in the browser's storage under `omarchy-game:four-legends-pinball:`. `tale` is the legend, `speed` the table speed, and `best`, `best1`, `best2` the best score at each speed. The shared frame keeps language, comfort, sound, keys and a log.

## Adding content

A legend is an entry in `TALES`, a scene in `SCENES`, and its `<id>_*` texts in six languages. Some drawing code (`skyline`, `buildCentre`) treats legends by name.

## Tests

- `npm test`: checks that `index.html` is up to date, that every language has every text, and tests shared parts.
- `npm run coverage` and `npm run mutation`: hold `src/physics.js`, `src/shared/kit.js` and `src/shared/binds.js`. Mutation needs Node 24 or newer.
- `bash scripts/browser.sh test-browser/measure/rounds.js`: plays 24 seeded rounds, and prints how fast a step is and a fingerprint of every ball's way. It must not change unless the physics is meant to. Its player's timing varies like a person's. One that flips like clockwork finds ways that repeat for ever, and says nothing about how hard the table is. Before the ball could spin the median round took 251 s, and since then 243 s, over 60 rounds.
- `npm run browser`: plays rounds in a headless browser. Needs `playwright-cli`.

## Known limits

- `src/table.js` has no unit tests. Its rules are checked only in the browser.
- Following the ball takes sight.
- The translations were made by an AI and no native speaker has checked them.
