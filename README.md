# Four Legends Pinball

A 3D pinball table for [Omarchy](https://omarchy.org) Game Vibes, told four ways: Norse (Fafnir's Curse), King Arthur (Excalibur), Greek myth (Forge of Etna) and Beowulf (Grendel's Mere). It follows your desktop theme and saves your best score. The table can run at three speeds, each with a best score of its own, and it pauses when you switch to another window.

![A round on the Excalibur table](screenshot.png)

The [story](docs/STORY.md) and the [walkthrough](docs/WALKTHROUGH.md) give everything away. [TECHNICAL.md](docs/TECHNICAL.md) says how it is built.

**[Play in the browser](https://lantern-row-games.github.io/four-legends-pinball/)**, with nothing to install. It needs a keyboard, a mouse or a gamepad.

## Install

```bash
omarchy games vibes install https://github.com/lantern-row-games/omarchy-four-legends-pinball-game.git
```

It then appears in Game Vibes as **Four Legends Pinball**.

## Controls

| Key | Action |
| --- | --- |
| 1 – 4 | Choose a legend; mid-round, then continue or start over |
| ← → / A D / Shift | Flippers |
| Space / ↓ | Hold to pull the plunger, release to launch |
| ↑ / W | Nudge (too often tilts the table) |
| Esc / P | Pause |
| G | New game, while paused (press twice) |
| S | Speed, on the title |
| I | Read out the score and what to aim for |
| O | Options, when paused or on the title |
| M | Sound on or off |
| ? | Help |

Every key and every gamepad button can be changed, in the options (`O`) under Controls: two keys and one button for each action. If something else already had the key, the two swap. Button names follow the gamepad: PlayStation, Xbox, Nintendo, or numbers for any other. `Esc` always pauses.

With a gamepad, the stick or the cross stands for the arrows. The bumpers or triggers are the flippers, A pulls the plunger, B nudges, Start pauses. On the title, pause, end and options screens the stick or the cross goes from button to button, A presses and B goes back.

## For everyone

- English, Portuguese, Spanish, French, German and Chinese (Simplified). It follows your system, or choose in the options. The translations were made by an AI and no native speaker has checked them yet, so corrections are welcome.
- Playable by keyboard alone or with a gamepad. What the display says is also read out by screen readers, though this has been checked only by automated tests so far. Following the ball still takes sight.
- Lights blink at most twice a second. Options (O) for less movement, where nothing blinks, and for no glow. Less movement is the default if your system asks for it. Text colours are adjusted where a theme would make them hard to read.
- If something goes wrong, the options have a log to look at or save. It stays on your computer, and leaves out file paths.

## Remove

```bash
omarchy games vibes remove four-legends-pinball
```

## Working on it

Change the parts in `src/`, then run `npm run build` to put them together into `index.html`. There is nothing to install.

- `npm test` checks that `index.html` is up to date, that every language has every text, and what all these games share in `src/shared/kit.js`, which `npm run coverage` and `npm run mutation` hold to 100% coverage and a 100% mutation score. The table itself, in `src/table.js`, has no unit tests.
- `npm run browser` plays whole rounds in a headless browser.

## Notes

One HTML file, using the three.js that Game Vibes supplies. It makes no network requests. Built with Claude Code.

Help is welcome, also without writing code: see [CONTRIBUTING.md](CONTRIBUTING.md).

Licensed under the [MIT licence](LICENSE). The frame around the game (menus, input, loop) grew out of Omarchy's game template, also under the MIT licence, with its own notice in `LICENSE-omarchy`.
