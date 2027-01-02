async () => {
  // How a round ends is seen first, then the page follows: by itself, or at a key. The next round looks as ever.
  const wait = ms => new Promise(r => setTimeout(r, ms));
  for (let i = 0; i < 100 && !window.T; i++) await wait(100);
  const errs = [];
  const out = {};
  addEventListener('error', e => errs.push(e.message));
  const key = (k, c = k) => {
    for (const type of ['keydown', 'keyup'])
      window.dispatchEvent(new KeyboardEvent(type, { key: k, code: c, bubbles: true, cancelable: true }));
  };
  const until = async f => {
    for (let i = 0; i < 300 && !f(); i++) await wait(30);
    return !!f();
  };
  T.comfort.motion = 'full'; // whatever an earlier script left
  const at = () =>
    T.camera.position
      .toArray()
      .map(v => v.toFixed(1))
      .join();
  const words = () => document.getElementById('over').classList.contains('show');
  const start = async () => {
    key(' ', 'Space');
    await until(() => T.state === 'playing');
  };
  // The last ball goes down the drain, by the game's own rules.
  const drain = () => {
    T.g.ball = 3;
    T.g.bonus = 20;
    T.g.saver = 0;
    Object.assign(T.balls[0], { x: 0.05, z: 9.8, gated: true });
    T.tick(120 * 4);
  };
  await start();
  await wait(1500);
  const home = at();
  const light = T.sun.intensity;
  drain();
  out.seen = T.state === 'ending' && !words() && T.score === 10000;
  await until(() => T.sinceEnd() > 0.7);
  out.rolls = T.rolled() > 0 && T.rolled() < T.score;
  out.full = await until(() => T.state === 'ending' && T.rolled() === T.score);
  out.dark = T.sun.intensity < light / 2 && at() !== home;
  out.page = (await until(() => T.state === 'over')) && words();
  await start();
  out.back = await until(() => at() === home && Math.abs(T.sun.intensity - light) < 0.01);
  drain();
  await until(() => T.sinceEnd() > 0.7);
  key(' ', 'Space');
  out.skips = (await until(() => T.state !== 'ending')) && T.state === 'over' && T.sinceEnd() < 3;
  T.comfort.motion = 'less';
  await start();
  await until(() => at() === home);
  drain();
  await until(() => T.sinceEnd() > 0.3);
  out.holdsStill = T.state === 'ending' && at() === home && T.rolled() === T.score && T.sun.intensity < light / 2;
  out.follows = await until(() => T.state === 'over');
  T.comfort.motion = 'full';
  return JSON.stringify({ ok: !errs.length && Object.values(out).every(Boolean), out, errs });
}
