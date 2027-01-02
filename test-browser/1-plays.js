async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  for (let i = 0; i < 100 && !window.T; i++) await wait(100);
  // A simple player: pulls the plunger, and flips when a ball comes near. Whole rounds, each to its end.
  const errs = [];
  const out = [];
  addEventListener('error', e => errs.push(e.message));
  const press = (key, code = key) => {
    for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key, code, bubbles: true, cancelable: true }));
  };
  for (let round = 0; round < 4; round++) {
    press(' ', 'Space');
    for (let i = 0; i < 100 && T.state !== 'playing'; i++) await wait(20);
    if (T.state !== 'playing') {
      errs.push(`round ${round} did not start: ${T.state}`);
      break;
    }
    let steps = 0;
    let pull = 0;
    let most = 0;
    const began = performance.now();
    while (T.state === 'playing' && steps < 120 * 600) {
      T.tick(1, () => {
        steps++;
        most = Math.max(most, T.balls.length);
        const waiting = T.balls.some(b => b.mode === 'free' && !b.gated && b.x > 5.1 && b.z > 8.2);
        if (waiting && !pull) {
          pull = 40 + ((steps * 7) % 80);
          T.press('ArrowDown');
          T.hold('ArrowDown', true);
        } else if (pull && --pull === 0) T.hold('ArrowDown', false);
        for (const f of T.flippers)
          T.hold(
            f.side < 0 ? 'ArrowLeft' : 'ArrowRight',
            T.balls.some(
              b => b.mode === 'free' && b.gated && b.z > 6.7 && b.z < 8.6 && (b.x - 0.05) * f.side > -0.1 && (b.x - 0.05) * f.side < 2.2,
            ),
          );
        for (const b of T.balls)
          if (![b.x, b.z, b.vx, b.vz].every(Number.isFinite) || Math.abs(b.x) > 7.5 || b.z < -11.5 || b.z > 12)
            errs.push(`a ball left the table at ${b.x}, ${b.z}`);
      });
      if (errs.length || performance.now() - began > 9000) break;
    }
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowDown']) T.hold(key, false);
    if (T.state === 'playing' && !errs.length) T.end(); // this player can last longer than the test waits: the round is ended for it, so that its best is kept
    out.push({ seconds: Math.round(steps / 120), score: Math.round(T.score), balls: most });
    if (errs.length || T.state === 'playing') break;
    for (let i = 0; i < 200 && T.state === 'ending'; i++) await wait(50);
    await wait(60);
  }
  if (out.length < 4 || !out.every(r => r.score > 1000)) errs.push('a round went wrong');
  const best = JSON.parse(localStorage.getItem(`omarchy-game:${T.name}:best`));
  if (best !== Math.max(...out.map(r => r.score))) errs.push(`kept ${best} as best`);
  return JSON.stringify({ ok: !errs.length, out, errs: errs.slice(0, 5) });
}
