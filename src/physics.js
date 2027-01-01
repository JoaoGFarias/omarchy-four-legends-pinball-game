// How balls move and what they do when they touch something. x runs right, z down the table, y up. Nothing here knows
// about points, sounds or pictures: what was touched, and how hard, is the answer.

export const BALL_R = 0.27; // ball radius
export const SLOPE = 17;
export const DROP = 55; // pull down the table, and straight down
export const MAX_SPEED = 42;
export const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
export const lerp = (a, b, t) => (1 - t) * a + t * b;

// Where to draw a ball: the share k of the way from the last step to this one. One that was put somewhere else is there at once.
export function between(ball, k) {
  const { was } = ball;
  // Stryker disable EqualityOperator: exactly that far may be either
  if (!was || Math.hypot(ball.x - was.x, ball.z - was.z) > 0.6) return ball;
  // Stryker restore EqualityOperator
  return { x: lerp(was.x, ball.x, k), y: lerp(was.y, ball.y, k), z: lerp(was.z, ball.z, k) };
}

// Pushes a ball out of what it is in, and turns it back from it. wx and wz are how fast the thing itself moves.
// The answer is how hard the two met, 0 if they were parting.
// `grip` is the friction there. It drags the ball's surface along, which bends its way and makes it spin, as much as it takes for
// the surface to stop sliding, and no more than the friction can. The ball is solid, so its surface gives in 2.5 times as easily
// as the whole ball. `spin` is how fast that surface runs, in metres a second.
export function bounce(ball, nx, nz, depth, e, wx = 0, wz = 0, grip = 0) {
  ball.x += nx * depth;
  ball.z += nz * depth;
  const vn = (ball.vx - wx) * nx + (ball.vz - wz) * nz;
  if (vn >= 0) return 0;
  const push = -(1 + (vn < -1.2 ? e / (1 - vn * 0.012) : 0)) * vn; // a hard hit gives back a smaller share
  ball.vx += nx * push;
  ball.vz += nz * push;
  const slides = (ball.vz - wz) * nx - (ball.vx - wx) * nz - ball.spin;
  const drag = clamp(-slides / 3.5, -grip * push, grip * push);
  ball.vx -= nz * drag;
  ball.vz += nx * drag;
  ball.spin -= 2.5 * drag;
  return -vn;
}

// Where a ball touches a wall, a line with round ends: which way out, how deep, and how far along it. Null if it doesn't.
export function touchLine(ball, line) {
  const dx = line.bx - line.ax;
  const dz = line.bz - line.az;
  const t = clamp(((ball.x - line.ax) * dx + (ball.z - line.az) * dz) / (dx * dx + dz * dz), 0, 1);
  const nx = ball.x - line.ax - dx * t;
  const nz = ball.z - line.az - dz * t;
  const reach = BALL_R + line.r;
  const d2 = nx * nx + nz * nz;
  if (d2 >= reach * reach || d2 === 0) return null;
  const d = Math.sqrt(d2);
  return { nx: nx / d, nz: nz / d, depth: reach - d, t };
}

// The same for a flipper, which is thinner at its tip, and how fast it moves there.
export function touchFlipper(ball, flipper) {
  // Stryker disable ArithmeticOperator: a side is 1 or -1, so times and divided by are the same
  const cos = Math.cos(flipper.angle) * -flipper.side;
  // Stryker restore ArithmeticOperator
  const sin = Math.sin(flipper.angle);
  const t = clamp(((ball.x - flipper.x) * cos + (ball.z - flipper.z) * sin) / flipper.length, 0, 1);
  const nx = ball.x - flipper.x - cos * t * flipper.length;
  const nz = ball.z - flipper.z - sin * t * flipper.length;
  const reach = BALL_R + lerp(0.24, 0.14, t);
  const d = Math.hypot(nx, nz);
  // Stryker disable EqualityOperator: just touching or just not is the same
  if (d >= reach || d === 0) return null;
  // Stryker restore EqualityOperator
  const arm = t * flipper.length;
  return {
    nx: nx / d,
    nz: nz / d,
    depth: reach - d,
    // Stryker disable ArithmeticOperator: a side is 1 or -1
    wx: flipper.omega * arm * Math.sin(flipper.angle) * flipper.side,
    // Stryker restore ArithmeticOperator
    wz: flipper.omega * arm * Math.cos(flipper.angle),
  };
}

// Turns a flipper toward where it should be: fast up, slower down, and dead still at either end.
export function swing(flipper, dt) {
  const goal = flipper.up ? -0.49 : 0.49;
  const direction = Math.sign(goal - flipper.angle);
  const most = flipper.up ? 18.5 : 11;
  flipper.omega = direction ? clamp(flipper.omega + direction * (flipper.up ? 1100 : 500) * dt, -most, most) : 0;
  flipper.angle += flipper.omega * dt;
  // Stryker disable EqualityOperator,ArithmeticOperator: the direction is 1, 0 or -1, and exactly there it stays there
  if ((goal - flipper.angle) * direction <= 0) {
    // Stryker restore EqualityOperator,ArithmeticOperator
    flipper.angle = goal;
    flipper.omega = 0;
  }
}

// Rolls a free ball on, `steeper` times the usual slope. The answer is how hard it landed, if it fell on the table.
export function roll(ball, dt, steeper = 1) {
  ball.vz += SLOPE * dt * steeper;
  const drag = 1 - 0.09 * dt;
  ball.vx *= drag;
  ball.vz *= drag;
  ball.spin *= 1 - 1.2 * dt; // the table under it slows the spin
  const speed = Math.hypot(ball.vx, ball.vz);
  // Stryker disable EqualityOperator: exactly as fast as it may be changes nothing
  if (speed > MAX_SPEED) {
    // Stryker restore EqualityOperator
    ball.vx *= MAX_SPEED / speed;
    ball.vz *= MAX_SPEED / speed;
  }
  ball.x += ball.vx * dt;
  ball.z += ball.vz * dt;
  // Stryker disable EqualityOperator,ConditionalExpression: only saves time, one that lies on the table would land softly at once
  if (ball.y <= 0) return 0;
  // Stryker restore EqualityOperator,ConditionalExpression
  ball.vy -= DROP * dt;
  ball.y += ball.vy * dt;
  // Stryker disable EqualityOperator: exactly on the table is on it a moment later
  if (ball.y > 0) return 0;
  // Stryker restore EqualityOperator
  const landed = -ball.vy;
  // Stryker disable EqualityOperator: exactly as hard as that may be either
  const springs = landed > 3;
  // Stryker restore EqualityOperator
  ball.y = springs ? 0.001 : 0;
  ball.vy = springs ? landed * 0.25 : 0;
  return springs ? landed : 0;
}

// Moves a ball along the rail of a ramp: 'made' once it is over the top, 'back' when it rolled out where it came in,
// 'out' when it left at the far end.
export function ride(ball, dt) {
  const { pts, ds, length, split } = ball.rail;
  const i = clamp(Math.floor(ball.s / ds), 0, pts.length - 2);
  const a = pts[i];
  const b = pts[i + 1];
  const tx = (b.x - a.x) / ds;
  const ty = (b.y - a.y) / ds;
  const tz = (b.z - a.z) / ds;
  ball.v += (SLOPE * tz - DROP * ty) * dt;
  ball.v *= 1 - (ball.s > split && ball.v > 9 ? 1.6 : 0.12) * dt;
  ball.s += ball.v * dt;
  if (ball.s <= 0) {
    Object.assign(ball, { mode: 'free', made: false, y: 0, vy: 0, z: ball.rail.z + 0.01, vx: 0, vz: Math.abs(ball.v) });
    return 'back';
  }
  if (ball.s >= length) {
    const v = Math.min(ball.v, 7);
    Object.assign(ball, { mode: 'free', made: false, x: b.x, z: b.z, y: b.y, vy: 0, vx: tx * v, vz: tz * v });
    return 'out';
  }
  const t = ball.s / ds - i;
  ball.off *= 1 - 4 * dt;
  ball.x = lerp(a.x, b.x, t) + ball.off;
  ball.y = lerp(a.y, b.y, t);
  ball.z = lerp(a.z, b.z, t);
  if (ball.made || ball.s <= split) return null;
  ball.made = true;
  return 'made';
}

// Balls push each other apart and swap their speeds. On one rail they can only do so along it. `met` hears how hard.
export function meet(a, b, met) {
  if (a.mode === 'held' || b.mode === 'held') return;
  if (a.mode === 'rail' || b.mode === 'rail') {
    if (a.rail !== b.rail || a.mode !== b.mode || Math.abs(a.s - b.s) >= 2 * BALL_R) return;
    // Stryker disable EqualityOperator: of two in one place either may be the one behind
    const [back, front] = a.s < b.s ? [a, b] : [b, a];
    // Stryker restore EqualityOperator
    const gap = 2 * BALL_R - (front.s - back.s);
    back.s -= gap / 2;
    front.s += gap / 2;
    if (back.v <= front.v) return;
    [back.v, front.v] = [front.v, back.v];
    met(9);
    return;
  }
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const d = Math.hypot(dx, dz);
  if (d >= 2 * BALL_R || d === 0 || Math.abs(a.y - b.y) > 0.5) return;
  const nx = dx / d;
  const nz = dz / d;
  const push = (2 * BALL_R - d) / 2;
  const vn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
  a.x -= nx * push;
  a.z -= nz * push;
  b.x += nx * push;
  b.z += nz * push;
  // Stryker disable EqualityOperator: nothing is given at no speed
  if (vn >= 0) return;
  // Stryker restore EqualityOperator
  const k = -vn * 0.95;
  a.vx -= nx * k;
  a.vz -= nz * k;
  b.vx += nx * k;
  b.vz += nz * k;
  if (vn < -1) met(-vn);
}
