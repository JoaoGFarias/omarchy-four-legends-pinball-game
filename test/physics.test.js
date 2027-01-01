// How balls move: against walls and flippers, on ramps and against each other.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BALL_R, SLOPE, DROP, MAX_SPEED, between, bounce, touchLine, touchFlipper, swing, roll, ride, meet } from '../src/physics.js';

const near = (a, b, d = 1e-9) => assert.ok(Math.abs(a - b) <= d, `${a} is not ${b}`);
const ball = more => ({ x: 0, z: 0, y: 0, vx: 0, vz: 0, vy: 0, spin: 0, mode: 'free', ...more });
const DT = 1 / 960;

test('a soft touch only stops a ball, a hit gives some back, and a hard one a smaller share', () => {
  const b = ball({ vx: 3, vz: 1 });
  assert.equal(bounce(b, 0, -1, 0.1, 0.5), 1);
  assert.deepEqual([b.x, b.z, b.vx, b.vz], [0, -0.1, 3, 0]);
  const edge = ball({ vz: 1.2 });
  bounce(edge, 0, -1, 0, 0.5);
  near(edge.vz, 0);
  const back = speed => {
    const hit = ball({ vz: speed });
    assert.equal(bounce(hit, 0, -1, 0, 0.5), speed);
    return -hit.vz / speed;
  };
  near(back(10), 0.5 / 1.12);
  near(back(40), 0.5 / 1.48);
});

test('a bounce off something aslant turns only the part that goes into it', () => {
  const b = ball({ vx: 10, vz: 0 });
  near(bounce(b, -0.6, 0.8, 0.5, 0.5), 6);
  const push = 6 * (1 + 0.5 / 1.072);
  near(b.vx, 10 - 0.6 * push);
  near(b.vz, 0.8 * push);
  near(b.x, -0.3);
  near(b.z, 0.4);
});

const surface = b => b.vx - b.spin; // how fast the ball's skin slides along a wall below it
const energy = b => b.vx ** 2 + b.vz ** 2 + b.spin ** 2 / 2.5;

test('a wall that grips drags the ball along until its surface stops sliding, and never gives it energy', () => {
  const hit = (more, grip, wx = 0) => {
    const b = ball({ vz: 10, ...more });
    const was = energy(b);
    bounce(b, 0, -1, 0, 0.5, wx, 0, grip);
    if (!wx) assert.ok(energy(b) <= was);
    return b;
  };
  const push = 10 * (1 + 0.5 / 1.12);
  // a fast slide is braked by as much as the friction can
  const fast = hit({ vx: 30 }, 0.3);
  near(fast.vx, 30 - 0.3 * push);
  near(fast.spin, 2.5 * 0.3 * push);
  near(hit({ vx: -30 }, 0.3).vx, -30 + 0.3 * push);
  near(fast.vz, 10 - push);
  // a slow one only until nothing slides any more
  const slow = hit({ vx: 7 }, 0.9);
  near(slow.vx, 5);
  near(slow.spin, 5);
  near(surface(slow), 0);
  // a ball that spins is thrown aside by it
  const spun = hit({ spin: 7 }, 0.9);
  near(spun.vx, 2);
  near(surface(spun), 0);
  // and nothing happens without grip, or if it rolls along already
  near(hit({ vx: 7 }, 0).vx, 7);
  near(hit({ vx: 7, spin: 7 }, 0.9).vx, 7);
  // a wall that moves along takes the ball with it
  near(hit({}, 0.9, 7).vx, 2);
});

test('grip works the same whichever way the wall lies', () => {
  for (const angle of [0.4, 2, 4]) {
    const [nx, nz] = [Math.cos(angle), Math.sin(angle)];
    const b = ball({ vx: -10 * nx - 7 * nz, vz: -10 * nz + 7 * nx });
    bounce(b, nx, nz, 0, 0.5, 0, 0, 0.9);
    near(-b.vx * nz + b.vz * nx, 5);
    near(b.spin, 5);
    const moved = ball({ vx: -10 * nx, vz: -10 * nz });
    bounce(moved, nx, nz, 0, 0.5, -7 * nz, 7 * nx, 0.9);
    near(-moved.vx * nz + moved.vz * nx, 2);
  }
});

test('a ball that is leaving is pushed out but not turned', () => {
  const b = ball({ vx: 2 });
  assert.equal(bounce(b, 1, 0, 0.2, 0.5), 0);
  assert.deepEqual([b.x, b.vx], [0.2, 2]);
  const rest = ball();
  assert.equal(bounce(rest, 0, 1, 0, 0.5), 0);
});

test('what moves itself gives its speed to the ball', () => {
  const b = ball();
  assert.equal(bounce(b, 0, -1, 0, 0.5, 0, -10), 10);
  near(b.vz, -10 - 5 / 1.12);
  const side = ball({ vx: 1 });
  assert.equal(bounce(side, 1, 0, 0, 0.5, 2, 0), 1);
  near(side.vx, 2);
});

test('a wall is touched along its length and round its ends', () => {
  const wall = { ax: 0, az: 0, bx: 4, bz: 0, r: 0.1 };
  const reach = BALL_R + 0.1;
  const mid = touchLine(ball({ x: 1, z: -0.3 }), wall);
  assert.deepEqual([mid.nx, mid.nz, mid.t], [0, -1, 0.25]);
  near(mid.depth, reach - 0.3);
  const end = touchLine(ball({ x: 4.2, z: 0.2 }), wall);
  near(end.nx, Math.SQRT1_2);
  near(end.nz, Math.SQRT1_2);
  assert.equal(end.t, 1);
  const start = touchLine(ball({ x: -0.3, z: 0 }), wall);
  assert.deepEqual([start.nx, start.t], [-1, 0]);
  assert.equal(touchLine(ball({ x: 1, z: reach }), wall), null);
  assert.equal(touchLine(ball({ x: 1, z: 0 }), wall), null); // right in it: no way is out
  assert.equal(touchLine(ball({ x: 4.3, z: 0.3 }), wall), null);
  // one that lies aslant, away from the middle of the table
  const slant = { ax: 1, az: 2, bx: 4, bz: 6, r: 0.1 };
  const s = touchLine(ball({ x: 2.5 + 0.8 * 0.3, z: 4 - 0.6 * 0.3 }), slant);
  near(s.nx, 0.8);
  near(s.nz, -0.6);
  near(s.t, 0.5);
  near(s.depth, reach - 0.3);
});

const flipper = more => ({ side: -1, x: -2, z: 7, length: 2, angle: 0, omega: 0, up: false, ...more });

test('a flipper is thinner at its tip, and moves fastest there', () => {
  const at = (x, z, more) => touchFlipper(ball({ x, z }), flipper(more));
  near(at(-2, 7 - 0.4).depth, BALL_R + 0.24 - 0.4);
  near(at(0, 7 - 0.4).depth, BALL_R + 0.14 - 0.4);
  near(at(-1, 7 - 0.4).depth, BALL_R + 0.19 - 0.4);
  near(at(0.3, 7).nx, 1);
  near(at(-1, 7.4).nz, 1);
  assert.equal(at(-1, 7 - BALL_R - 0.191), null);
  assert.equal(at(-1, 7), null);
  assert.equal(at(-2.6, 7), null);
  const moving = at(-1, 6.6, { omega: -10 });
  near(moving.wx, 0);
  near(moving.wz, -10);
  near(at(0, 6.6, { omega: -10 }).wz, -20);
  near(at(-2, 6.6, { omega: -10 }).wz, 0);
});

test('left and right flippers are each other’s mirror, also aslant', () => {
  for (const angle of [-0.49, 0.2, 0.49]) {
    const left = flipper({ angle, omega: -12 });
    const right = flipper({ angle, omega: -12, side: 1, x: 2 });
    const x = -2 + Math.cos(angle) * 1.5 + Math.sin(angle) * 0.4;
    const z = 7 + Math.sin(angle) * 1.5 - Math.cos(angle) * 0.4;
    const a = touchFlipper(ball({ x, z }), left);
    const b = touchFlipper(ball({ x: -x, z }), right);
    near(a.nx, Math.sin(angle));
    near(a.nz, -Math.cos(angle));
    near(a.depth, BALL_R + 0.24 - 0.075 - 0.4);
    near(b.nx, -a.nx);
    near(b.nz, a.nz);
    near(b.wx, -a.wx);
    near(b.wz, a.wz);
    // the speed there is the turning speed times how far out, straight across the flipper
    near(a.wx, -Math.sin(angle) * -12 * 1.5);
    near(a.wz, Math.cos(angle) * -12 * 1.5);
  }
});

test('a flipper goes up fast, comes down slower, and stops dead', () => {
  const time = up => {
    const f = flipper({ angle: up ? 0.49 : -0.49, up });
    let n = 0;
    let fastest = 0;
    while (f.angle !== (up ? -0.49 : 0.49) && n < 999) {
      swing(f, DT);
      fastest = Math.max(fastest, Math.abs(f.omega));
      n++;
    }
    assert.equal(f.omega, 0);
    swing(f, DT);
    assert.deepEqual([f.angle, f.omega], [up ? -0.49 : 0.49, 0]);
    return [n, fastest];
  };
  assert.deepEqual(time(true), [59, 18.5]);
  assert.deepEqual(time(false), [96, 11]);
  const f = flipper({ angle: 0.49, up: true });
  swing(f, DT);
  near(f.omega, -1100 * DT);
  near(f.angle, 0.49 - 1100 * DT * DT);
  const down = flipper({ angle: -0.49 });
  swing(down, DT);
  near(down.omega, 500 * DT);
});

test('a ball rolls down the table, loses a little, and is never too fast', () => {
  const b = ball({ x: 1, z: 2, vx: 3, vz: 4 });
  assert.equal(roll(b, DT), 0);
  const drag = 1 - 0.09 * DT;
  near(b.vx, 3 * drag);
  near(b.vz, (4 + SLOPE * DT) * drag);
  near(b.x, 1 + b.vx * DT);
  near(b.z, 2 + b.vz * DT);
  assert.equal(b.y, 0);
  const spun = ball({ spin: 5 });
  roll(spun, DT);
  near(spun.spin, 5 * (1 - 1.2 * DT));
  const steep = ball();
  roll(steep, DT, 1.5);
  near(steep.vz, SLOPE * 1.5 * DT * drag);
  const fast = ball({ vx: -60, vz: 80 });
  roll(fast, DT);
  near(Math.hypot(fast.vx, fast.vz), MAX_SPEED);
  near(fast.vx / fast.vz, -60 / (80 + SLOPE * DT));
});

test('a ball in the air falls, and springs up again once if it fell far', () => {
  const b = ball({ y: 1 });
  let steps = 0;
  let hard = 0;
  while (!hard && steps++ < 999) hard = roll(b, DT);
  near(hard, Math.sqrt(2 * DROP), 0.1);
  near(steps * DT, Math.sqrt(2 / DROP), 0.003);
  near(b.vy, hard / 4);
  assert.equal(b.y, 0.001);
  const first = ball({ y: 1 });
  roll(first, DT);
  near(first.vy, -DROP * DT);
  near(first.y, 1 - DROP * DT * DT);
  const low = ball({ y: 0.01 });
  for (let i = 0; i < 50; i++) assert.equal(roll(low, DT), 0);
  assert.deepEqual([low.y, low.vy], [0, 0]);
  const three = ball({ y: 1e-9, vy: -3 + DROP * DT });
  assert.equal(roll(three, DT), 0);
  assert.equal(three.y, 0);
});

// A ramp: up 1 over its first 4 metres, then level for 4 and over to the right.
const pts = [...Array(9)].map((_, i) => ({ x: i > 4 ? i - 4 : 0, y: Math.min(i, 4) / 4, z: 3 - Math.min(i, 4) }));
const rail = { pts, ds: 1, length: 8, split: 4, x: 0, z: 3 };
const riding = more => ball({ mode: 'rail', rail, s: 0.5, v: 10, off: 0.2, ...more });

test('a ball on a ramp slows uphill and follows the rail', () => {
  const b = riding();
  assert.equal(ride(b, DT), null);
  near(b.v, (10 + (-SLOPE - DROP / 4) * DT) * (1 - 0.12 * DT));
  near(b.s, 0.5 + b.v * DT);
  near(b.off, 0.2 * (1 - 4 * DT));
  near(b.x, b.off);
  near(b.y, b.s / 4);
  near(b.z, 3 - b.s);
  const along = riding({ s: 6.25, v: 5, off: 0, made: true });
  assert.equal(ride(along, DT), null);
  near(along.v, 5 * (1 - 0.12 * DT));
  near(along.x, along.s - 4);
  assert.deepEqual([along.y, along.z], [1, -1]);
});

test('a ramp may be drawn in steps of any length, and the end throws the ball the way it points', () => {
  const fine = { pts: [...Array(5)].map((_, i) => ({ x: i * 0.3, y: 0, z: 3 - i * 0.4 })), ds: 0.5, length: 2, split: 9, x: 0, z: 3 };
  const b = riding({ rail: fine, s: 1.25, v: 2, off: 0 });
  ride(b, DT);
  near(b.v, (2 - SLOPE * 0.8 * DT) * (1 - 0.12 * DT));
  near(b.x, b.s * 0.6);
  near(b.z, 3 - b.s * 0.8);
  const out = riding({ rail: fine, s: 1.9999, v: 5, off: 0 });
  assert.equal(ride(out, DT), 'out');
  near(out.vx, out.v * 0.6);
  near(out.vz, out.v * -0.8);
  const steep = { ...fine, pts: fine.pts.map((p, i) => ({ x: 0, y: i * 0.25, z: 3 })) };
  const up = riding({ rail: steep, s: 0.25, v: 2 });
  ride(up, DT);
  near(up.v, (2 - DROP * 0.5 * DT) * (1 - 0.12 * DT));
  // one that turns: only the piece the ball is on counts
  const bent = { ...fine, pts: fine.pts.map((p, i) => ({ x: Math.max(0, i - 2) * 0.5, y: 0, z: 3 - Math.min(i, 2) * 0.5 })) };
  const turned = riding({ rail: bent, s: 1.25, v: 2, off: 0 });
  ride(turned, DT);
  near(turned.x, turned.s - 1);
  near(turned.z, 2);
  const across = riding({ rail: { ...fine, pts: fine.pts.map((p, i) => ({ x: i * 0.5, y: 0, z: 3 })) }, s: 1.9999, v: 5, off: 0 });
  ride(across, DT);
  near(across.vx, across.v);
});

test('past the top it has made it, once, and a fast one is slowed there', () => {
  const b = riding({ s: 3.999, v: 20 });
  assert.equal(ride(b, DT), 'made');
  assert.equal(b.made, true);
  const v = b.v;
  assert.equal(ride(b, DT), null);
  near(b.v, v * (1 - 1.6 * DT));
  const nine = riding({ s: 5, v: 9, made: true });
  ride(nine, DT);
  near(nine.v, 9 * (1 - 0.12 * DT));
  const there = riding({ s: 4, v: 20 });
  ride(there, DT);
  near(there.v, 20 * (1 - 0.12 * DT));
  const still = riding({ s: 4, v: 0, rail: { ...rail, split: 5 } });
  assert.equal(ride(still, DT), null);
  const atTop = riding({ s: 5, v: 0 });
  atTop.rail = { ...rail, split: 5 };
  assert.equal(ride(atTop, DT), null);
});

test('too slow, it rolls back out where it came in, and a fast one leaves at the end', () => {
  const b = riding({ s: 0.001, v: -6, made: true, y: 0.5, vy: 1 });
  assert.equal(ride(b, DT), 'back');
  assert.deepEqual([b.mode, b.made, b.y, b.vy, b.z, b.vx], ['free', false, 0, 0, 3.01, 0]);
  near(b.vz, 6, 0.1);
  assert.ok(b.vz > 6);
  const out = riding({ s: 7.999, v: 30, made: true, vy: 3 });
  assert.equal(ride(out, DT), 'out');
  assert.deepEqual([out.mode, out.made, out.x, out.y, out.z, out.vx, out.vz, out.vy], ['free', false, 4, 1, -1, 7, 0, 0]);
  const slow = riding({ s: 7.999, v: 4, made: true });
  ride(slow, DT);
  near(slow.vx, 4, 0.01);
  for (const [s, v, how] of [
    [0, 0, 'back'],
    [8, 0, 'out'],
  ])
    assert.equal(ride(riding({ s, v, made: true, rail: { ...rail, pts: pts.map(p => ({ ...p, y: 0, z: 0 })) } }), DT), how);
});

test('two balls push each other apart and swap their speed along the line between them', () => {
  const heard = [];
  const a = ball({ vx: 10, vz: 2 });
  const b = ball({ x: 0.5 });
  meet(a, b, hard => heard.push(hard));
  assert.deepEqual(heard, [10]);
  near(a.vx, 0.5);
  near(b.vx, 9.5);
  assert.deepEqual([a.vz, b.vz, a.z, b.z], [2, 0, 0, 0]);
  near(b.x - a.x, 2 * BALL_R);
  near(a.x + b.x, 0.5);
  const c = ball({ x: 1, z: 1, vz: 5 });
  const d = ball({ x: 1, z: 1.5, vx: 1 });
  meet(c, d, hard => heard.push(hard));
  near(c.vz, 0.25);
  near(d.vz, 4.75);
  near(d.z - c.z, 2 * BALL_R);
  near(d.z + c.z, 2.5);
  // and aslant, where both ways count
  const e = ball({ vx: 3, vz: 4 });
  const f = ball({ x: 0.3, z: 0.4 });
  meet(e, f, hard => heard.push(hard));
  near(e.vx, 3 - 0.6 * 4.75);
  near(f.vz, 0.8 * 4.75);
  near(Math.hypot(f.x - e.x, f.z - e.z), 2 * BALL_R);
});

test('balls that part, are level with nobody, or only just touch, are left alone', () => {
  const never = () => assert.fail('nothing to hear');
  const a = ball({ vx: -1 });
  const b = ball({ x: 0.5 });
  meet(a, b, never);
  near(b.x - a.x, 2 * BALL_R);
  assert.equal(a.vx, -1);
  for (const more of [{ x: 2 * BALL_R }, { x: 0 }, { x: 0.5, y: 0.51 }, { x: 0.5, mode: 'held' }, { x: 0.5, mode: 'rail', rail, s: 0 }]) {
    const one = ball({ vx: 5, s: 0, rail }); // it was on that rail a while ago
    const other = ball(more);
    meet(one, other, never);
    meet(other, one, never);
    assert.deepEqual([one.x, one.vx, other.x], [0, 5, more.x]);
  }
  const level = [ball({ vx: 5, y: 1 }), ball({ x: 0.5, y: 1.5 })];
  let n = 0;
  meet(...level, () => n++);
  assert.equal(n, 1);
  const soft = [ball({ vx: 1 }), ball({ x: 0.5 })];
  meet(...soft, never);
  near(soft[1].vx, 0.95);
});

test('on one rail the one behind pushes the one in front', () => {
  for (const turned of [false, true]) {
    let n = 0;
    const back = riding({ s: 2, v: 8 });
    const front = riding({ s: 2.4, v: 3 });
    meet(...(turned ? [front, back] : [back, front]), () => n++);
    assert.deepEqual([back.v, front.v, n], [3, 8, 1]);
    near(front.s - back.s, 2 * BALL_R);
    near(front.s + back.s, 4.4);
  }
  const never = () => assert.fail('nothing to hear');
  const apart = [riding({ s: 2, v: 3 }), riding({ s: 2.4, v: 3 })];
  meet(...apart, never);
  near(apart[1].s - apart[0].s, 2 * BALL_R);
  const far = [riding({ s: 2, v: 8 }), riding({ s: 2 + 2 * BALL_R, v: 3 })];
  meet(...far, never);
  assert.equal(far[0].v, 8);
  const other = [riding({ s: 2, v: 8 }), riding({ s: 2.2, v: 3, rail: { ...rail } })];
  meet(...other, never);
  assert.equal(other[0].v, 8);
});

test('a ball is drawn between its last two places, unless it was put somewhere else', () => {
  const b = ball({ x: 1.2, y: 0.4, z: 3, was: { x: 1, y: 0.2, z: 2.6 } });
  const at = between(b, 0.25);
  near(at.x, 1.05);
  near(at.y, 0.25);
  near(at.z, 2.7);
  assert.equal(between(ball({ x: 5 }), 0.5).x, 5);
  for (const far of [
    { x: 1.7, z: 2.6 },
    { x: 1, z: 2 - 0.01 },
  ])
    assert.equal(between({ ...b, ...far }, 0.25).x, far.x);
  near(between({ ...b, x: 1, z: 2.01 }, 0.5).z, 2.305);
});
