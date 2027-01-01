// Whole rounds as fast as they go: how long a step takes, a fingerprint of every ball's way, and how the rounds went.
// human: a player whose timing varies, to compare difficulty. Without, one that flips like clockwork.
async () => {
  const human = true;
  const rounds = 40;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  for (let i = 0; i < 100 && !window.T; i++) await wait(100);
  const out = [];
  const times = [];
  const still = { taps: 0, most: 0, jump: 0 };
  for (let round = 0; round < rounds; round++) {
    T.seed(round + 1);
    let dice = round + 1;
    const chance = () => (dice = (dice * 16807) % 2147483647) / 2147483647;
    for (const f of T.flippers) f.bot = null;
    T.show('title');
    T.start();
    let steps = 0;
    let pull = 0;
    let sum = 0;
    let h = 2166136261;
    let drains = 0;
    let was = 1;
    while (T.state === 'playing' && steps < 120 * 400) {
      const t0 = performance.now();
      T.tick(1, () => {
        steps++;
        const waiting = T.balls.some(b => b.mode === 'free' && !b.gated && b.x > 5.1 && b.z > 8.2);
        if (waiting && !pull) {
          pull = 40 + ((steps * 7) % 80);
          T.press('ArrowDown');
          T.hold('ArrowDown', true);
        } else if (pull && --pull === 0) T.hold('ArrowDown', false);
        for (const f of T.flippers) {
          const near = T.balls.find(
            b => b.mode === 'free' && b.gated && b.z > 6.2 && b.z < 8.6 && (b.x - 0.05) * f.side > -0.1 && (b.x - 0.05) * f.side < 2.2,
          );
          const key = f.side < 0 ? 'ArrowLeft' : 'ArrowRight';
          if (!human) {
            T.hold(key, !!near && near.z > 6.7);
            continue;
          }
          // somebody whose timing varies: flips early or late, holds for a moment, and lets go
          f.bot ??= { until: 0, rest: 0, line: 6.9 };
          if (steps < f.bot.until) continue;
          T.hold(key, false);
          if (!near) f.bot.line = 6.5 + chance() * 0.9;
          else if (near.z > f.bot.line && steps > f.bot.rest) {
            T.hold(key, true);
            f.bot.until = steps + 12 + chance() * 20;
            f.bot.rest = f.bot.until + 10 + chance() * 15;
            f.bot.line = 6.5 + chance() * 0.9;
          }
        }
        for (const b of T.balls) {
          still.most = Math.max(still.most, Math.hypot(b.vx, b.vz));
          for (const v of [b.x, b.z, b.vx, b.vz, b.y]) {
            const q = new Uint32Array(new Float64Array([v]).buffer);
            h = Math.imul(h ^ q[0], 16777619);
            h = Math.imul(h ^ q[1], 16777619);
          }
        }
      });
      times.push(performance.now() - t0);
    }
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowDown']) T.hold(key, false);
    if (T.state === 'playing') T.end();
    out.push([Math.round(steps / 120), Math.round(T.score), (h >>> 0).toString(36), T.g.ramps, T.g.pops, T.g.multiballs]);
  }
  times.sort((a, b) => a - b);
  const mid = k => [...out].map(o => o[k]).sort((a, b) => a - b)[out.length >> 1];
  let hash = 0;
  for (const o of out) for (const c of o[2]) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) | 0;
  return JSON.stringify({
    ok: true,
    hash,
    seconds: mid(0),
    score: mid(1),
    ramps: mid(3),
    pops: mid(4),
    multi: out.reduce((s, o) => s + o[5], 0),
    full: out.filter(o => o[0] >= 400).length,
    most: still.most,
    mean: times.reduce((a, b) => a + b, 0) / times.length,
    slow: times[Math.floor(times.length * 0.99)],
    max: times.at(-1),
    out: out.slice(0, 3),
  });
}
