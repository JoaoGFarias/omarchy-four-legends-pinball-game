// =============================================================================
// THE GAME — Four Legends, one pinball table told four ways. x runs right, z runs down the table toward the player,
// y is up. Balls move in 2D against the colliders, or in 1D along a ramp's rail.
// =============================================================================
const BALL_R = 0.27; // ball radius
const CENTRE_X = 0.05; // the playfield's centre line
const LANE_X = 5.6;
const REST_Z = 8.6; // where a ball waits on the plunger
const SLOPE = 17;
const DROP = 55; // pull down the table, and straight down
const SUBSTEPS = 8;
const MAX_SPEED = 42;
const SAUCER = { x: CENTRE_X, z: -2.7 };
const across = x => 2 * CENTRE_X - x;
const { lerp, clamp, damp } = THREE.MathUtils;
const DARK = PALETTE.mode === 'dark';
const SERIF = 'Cinzel, "Palatino Linotype", Palatino, Georgia, "Noto Serif", ' + (LANG === 'zh' ? `${HAN}, ` : '') + 'serif';
const ZH = LANG === 'zh'; // few letters, each wide and full of strokes: they are drawn larger
const mix = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t);
const css = color => '#' + new THREE.Color(color).getHexString();

const colliders = [];
const sensors = [];
const rails = [];
const flippers = [];
const bumpers = [];
const slings = [];
const inserts = {};
const drops = { core: [], volt: [] }; // the two drop-target banks
const standups = [];
const beacons = [];
let balls = [];
let ballMeshes = [];
let timers = [];
let lockMeshes = [];
let spinner;
let plungerMesh;
let sparks;
let dmd;
let wedge;
let game = {}; // everything about the round in progress
let time = 0;
const view = { base: new THREE.Vector3(), target: new THREE.Vector3(), x: 0, z: 0 };

// ---- Sound: every mechanism is modelled once as a short recording, then played with small changes
// of pitch, loudness and left-right place, so no two hits are quite the same. ----------------------
const TAU = Math.PI * 2;
let bank = null;
let bus = null;
let rollGain;
let wireGain;
function bake(seconds, wave) {
  const rate = _audio.sampleRate;
  const buffer = _audio.createBuffer(1, Math.ceil(rate * seconds), rate);
  const data = buffer.getChannelData(0);
  let last = 0;
  let peak = 0;
  for (let i = 0; i < data.length; i++) {
    const white = Math.random() * 2 - 1;
    const t = i / rate;
    data[i] = wave(t, white, white - last) * Math.min(1, (data.length - i) / (rate * 0.004));
    last = white;
    peak = Math.max(peak, Math.abs(data[i]));
  }
  for (let i = 0; i < data.length; i++) data[i] /= peak || 1;
  return buffer;
}

const ring = (t, modes) => {
  let sum = 0;
  for (const [f, a, d] of modes) sum += a * Math.sin(TAU * f * t) * Math.exp(-t * d);
  return sum;
};

const thump = (t, from, to, decay) => Math.sin(TAU * (to * t + ((from - to) * (1 - Math.exp(-t * 60))) / 60)) * Math.exp(-t * decay);
function audioReady() {
  if (_muted || _audio?.state !== 'running') return false;
  if (bank) return true;
  bus = _audio.createDynamicsCompressor();
  bus.threshold.value = -14;
  bus.ratio.value = 5;
  bus.attack.value = 0.002;
  bus.release.value = 0.09;
  bus.connect(speakers());
  bank = {
    flipUp: bake(
      0.13,
      (t, w, h) =>
        h * Math.exp(-t * 900) * 0.9 +
        thump(t, 210, 85, 45) +
        ring(t, [
          [1840, 0.25, 90],
          [3120, 0.2, 130],
          [610, 0.3, 70],
        ]) +
        (t > 0.016 ? h * Math.exp(-(t - 0.016) * 500) * 0.45 : 0),
    ),
    flipDown: bake(0.09, (t, w, h) => h * Math.exp(-t * 700) * 0.6 + thump(t, 160, 110, 70) * 0.7 + ring(t, [[1250, 0.25, 110]])),
    bumper: bake(
      0.2,
      (t, w, h) =>
        h * Math.exp(-t * 600) +
        thump(t, 340, 95, 28) * 1.1 +
        ring(t, [
          [980, 0.35, 45],
          [2350, 0.3, 60],
          [4100, 0.15, 90],
        ]),
    ),
    sling: bake(
      0.12,
      (t, w, h) =>
        h * Math.exp(-t * 480) +
        thump(t, 420, 150, 50) +
        ring(t, [
          [1500, 0.4, 70],
          [3600, 0.2, 100],
        ]),
    ),
    clack: bake(
      0.12,
      (t, w, h) =>
        h * Math.exp(-t * 750) * 0.8 +
        ring(t, [
          [920, 0.7, 65],
          [1570, 0.6, 80],
          [2480, 0.4, 110],
          [280, 0.5, 50],
        ]),
    ),
    reset: bake(0.3, (t, w, h) => {
      let sum = 0;
      for (const [at, a] of [
        [0, 1],
        [0.05, 0.6],
        [0.085, 0.8],
      ])
        if (t > at) {
          const u = t - at;
          sum +=
            a *
            (h * Math.exp(-u * 500) * 0.7 +
              thump(u, 200, 90, 45) +
              ring(u, [
                [1100, 0.4, 70],
                [1900, 0.3, 90],
              ]));
        }
      return sum;
    }),
    tick: bake(
      0.05,
      (t, w, h) =>
        h * Math.exp(-t * 1400) +
        ring(t, [
          [2700, 0.5, 170],
          [5200, 0.3, 240],
        ]),
    ),
    rubber: bake(0.1, (t, w) => w * Math.exp(-t * 500) * 0.3 + thump(t, 260, 170, 55)),
    steel: bake(
      0.16,
      (t, w, h) =>
        h * Math.exp(-t * 1500) +
        ring(t, [
          [2150, 0.4, 50],
          [3870, 0.35, 60],
          [6300, 0.3, 80],
        ]),
    ),
    glass: bake(
      0.09,
      (t, w, h) =>
        h * Math.exp(-t * 2500) +
        ring(t, [
          [4700, 0.7, 90],
          [7400, 0.5, 120],
        ]),
    ),
    flap: bake(
      0.35,
      (t, w, h) =>
        h * Math.exp(-t * 400) * 0.8 +
        ring(t, [
          [540, 0.4, 22],
          [1310, 0.5, 18],
          [2290, 0.4, 24],
          [3510, 0.3, 30],
        ]),
    ),
    ratchet: bake(0.03, (t, w, h) => h * Math.exp(-t * 1800) + ring(t, [[1700, 0.4, 220]])),
    spring: bake(
      0.4,
      (t, w, h) =>
        h * Math.exp(-t * 500) + thump(t, 300, 100, 30) + Math.sin(TAU * (330 + 60 * Math.sin(t * 190)) * t) * Math.exp(-t * 14) * 0.28,
    ),
    knock: bake(
      0.25,
      (t, w, h) =>
        h * Math.exp(-t * 500) +
        thump(t, 380, 120, 22) * 1.4 +
        ring(t, [
          [760, 0.7, 35],
          [1450, 0.4, 50],
        ]),
    ),
    scoop: bake(
      0.25,
      (t, w, h) =>
        w * Math.exp(-t * 120) * 0.35 +
        thump(t, 180, 70, 20) +
        ring(t, [
          [430, 0.4, 35],
          [1150, 0.2, 60],
        ]),
    ),
    drain: bake(0.7, (t, w) => {
      const rattle = 0.5 + 0.5 * Math.sin(TAU * 17 * t);
      return w * rattle * Math.exp(-t * 6) * 0.25 + thump(t, 120, 55, 9) + (t > 0.24 ? thump(t - 0.24, 170, 80, 26) : 0);
    }),
    chime: bake(
      1.1,
      (t, w, h) =>
        h * Math.exp(-t * 1500) * 0.3 +
        ring(t, [
          [523.25, 1, 4.5],
          [1444, 0.45, 9],
          [2826, 0.2, 16],
        ]),
    ),
    horn: bake(1.5, t => {
      let sum = 0;
      for (let k = 1; k < 9; k++)
        sum += (Math.sin(TAU * 146.8 * k * t + Math.sin(t * 32) * 0.05 * k) / k) * Math.exp((-k * 0.28) / (0.25 + Math.min(1, t * 5)));
      return sum * Math.min(1, t * 14) * Math.min(1, (1.5 - t) * 2.2);
    }),
    drum: bake(0.7, (t, w) => w * Math.exp(-t * 130) * 0.4 + thump(t, 130, 52, 7)),
    cry: bake(
      0.7,
      (t, w) => (Math.sin(TAU * (2500 * t - 900 * t * t) + Math.sin(t * 210) * 1.4) + w * 0.15) * Math.min(1, t * 30) * Math.exp(-t * 4),
    ),
    noise: bake(2, (t, w) => w),
  };
  const loop = (type, freq, q) => {
    const source = _audio.createBufferSource();
    const filter = _audio.createBiquadFilter();
    const gain = _audio.createGain();
    source.buffer = bank.noise;
    source.loop = true;
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(bus);
    source.start();
    return gain;
  };
  rollGain = loop('bandpass', 260, 0.8);
  wireGain = loop('bandpass', 2300, 5);
  return true;
}

function play(name, volume = 0.5, rate = 1, x = 0, delay = 0) {
  if (!audioReady()) return;
  const source = _audio.createBufferSource();
  const gain = _audio.createGain();
  const pan = _audio.createStereoPanner();
  source.buffer = bank[name];
  source.playbackRate.value = rate * (name === 'chime' || name === 'horn' ? 1 : 0.96 + Math.random() * 0.08);
  gain.gain.value = volume;
  pan.pan.value = clamp(x / 8, -0.7, 0.7);
  source.connect(gain).connect(pan).connect(bus);
  source.start(_audio.currentTime + delay);
}

const NOTES = [0, 2, 4, 7, 9, 12, 14, 16, 19];
const chime = (step, volume = 0.22, delay = 0) => play('chime', volume, 2 ** (NOTES[clamp(step, 0, 8)] / 12), 0, delay);
const fanfare = (steps, gap = 0.09) => steps.forEach((step, i) => chime(step, 0.28, i * gap));

// ---- Building ------------------------------------------------------------------------------------
const metalEnv = () => {
  // A small room of lamps for the chrome to reflect.
  const room = new THREE.Scene();
  room.background = mix(PALETTE.background, DARK ? '#000000' : '#ffffff', 0.3);
  const lamp = (color, power, w, h, x, y, z) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }),
    );
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  lamp('#ffffff', 5, 7, 2.4, 0, 9, 3);
  lamp('#ffffff', 3, 2, 8, 6, 7, -5);
  lamp(PALETTE.accent, 3, 5, 5, -9, 4, 0);
  lamp(PALETTE.magenta, 3, 5, 5, 9, 3, 2);
  lamp(PALETTE.yellow, 2.5, 9, 2, 0, 3, -10);
  lamp(PALETTE.foreground, 0.8, 14, 14, 0, -8, 0);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(room, 0.02).texture;
  pmrem.dispose();
  return texture;
};

let surfaces;
function materials() {
  const env = metalEnv();
  const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.45, ...extra });
  surfaces = {
    chrome: std(mix('#ffffff', PALETTE.foreground, 0.15), { metalness: 1, roughness: 0.16, envMap: env }),
    ball: std('#ffffff', {
      metalness: 1,
      roughness: 0.05,
      envMap: env,
      envMapIntensity: 1.6,
      emissive: '#ffffff',
      emissiveIntensity: DARK ? 0.38 : 0.12,
    }),
    body: std(mix(PALETTE.background, DARK ? PALETTE.orange : PALETTE.foreground, DARK ? 0.12 : 0.25), { roughness: 0.6 }),
    deck: std(mix(mix(PALETTE.background, PALETTE.orange, DARK ? 0.24 : 0.5), '#000000', DARK ? 0.1 : 0.3), { roughness: 0.7 }),
    gold: std(mix(PALETTE.yellow, '#ffffff', 0.12), {
      metalness: 1,
      roughness: 0.2,
      envMap: env,
      emissive: PALETTE.yellow,
      emissiveIntensity: 0.22,
    }),
    rubber: std(mix(PALETTE.foreground, '#ffffff', 0.5), { roughness: 0.8 }),
    ringBall: std(mix(PALETTE.yellow, '#ffffff', 0.2), {
      metalness: 1,
      roughness: 0.05,
      envMap: env,
      envMapIntensity: 1.6,
      emissive: PALETTE.yellow,
      emissiveIntensity: DARK ? 0.5 : 0.25,
    }),
    dark: std(mix(PALETTE.background, '#000000', 0.45), { roughness: 0.7 }),
    flipper: std(mix(PALETTE.foreground, '#ffffff', 0.75), { roughness: 0.3 }),
    flipBand: std(PALETTE.blue, { emissive: PALETTE.blue, emissiveIntensity: 0.7, roughness: 0.7 }),
    plastic: color => std(color, { emissive: color, emissiveIntensity: 0.25, roughness: 0.25 }),
    clear: color =>
      std(color, {
        emissive: color,
        emissiveIntensity: 0.22,
        roughness: 0.15,
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
  };
}

function add(geometry, material, x = 0, y = 0, z = 0, parent = scene, shadow = true) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function seg(ax, az, bx, bz, r = 0.08, more = {}) {
  const collider = { ax, az, bx, bz, r, e: 0.35, kind: 'steel', on: true, ...more };
  colliders.push(collider);
  return collider;
}

function wall(ax, az, bx, bz, { r = 0.08, h = 0.62, material = surfaces.chrome, ...more } = {}) {
  const length = Math.hypot(bx - ax, bz - az);
  const group = new THREE.Group();
  add(new THREE.BoxGeometry(length, h, r * 2), material, 0, h / 2, 0, group);
  for (const side of [-1, 1]) add(new THREE.CylinderGeometry(r, r, h, 12), material, (side * length) / 2, h / 2, 0, group);
  group.position.set((ax + bx) / 2, 0, (az + bz) / 2);
  group.rotation.y = -Math.atan2(bz - az, bx - ax);
  scene.add(group);
  return seg(ax, az, bx, bz, r, more);
}

function post(x, z, h = 0.75, color = PALETTE.yellow) {
  add(new THREE.CylinderGeometry(0.1, 0.1, h, 12), surfaces.chrome, x, h / 2, z);
  add(new THREE.TorusGeometry(0.11, 0.05, 8, 16), surfaces.rubber, x, 0.3, z).rotation.x = Math.PI / 2;
  add(new THREE.SphereGeometry(0.12, 12, 8), surfaces.plastic(color), x, h, z);
}

const archPoint = a => [0.55 + 5.55 * Math.cos(a), -6 - 4.5 * Math.sin(a)];

// The band around the centrepiece, drawn at the size of the playfield canvas.
const RUNES = {
  A: [
    [0, 10, 0, 0, 5, 3],
    [0, 3, 5, 6],
  ],
  N: [
    [2.5, 0, 2.5, 10],
    [0, 3.5, 5, 6.5],
  ],
  D: [[0, 0, 0, 10, 6, 0, 6, 10, 0, 0]],
  U: [[0, 10, 0, 0, 5, 4, 5, 10]],
  R: [[0, 10, 0, 0, 5, 2.5, 0, 5, 5, 10]],
  T: [
    [2.5, 0, 2.5, 10],
    [0, 3, 2.5, 0, 5, 3],
  ],
  '.': [[2.5, 4, 2.5, 6]],
};

function band(ink, x, y, colors) {
  ink.save();
  ink.translate(x, y);
  ink.fillStyle = css(mix(PALETTE.background, '#000000', DARK ? 0.55 : 0.9));
  ink.beginPath();
  ink.arc(0, 0, 282, 0, TAU);
  ink.fill();
  const metal = ink.createLinearGradient(-270, -270, 270, 270);
  [
    [0, 0.55],
    [0.3, 0],
    [0.5, 0.4],
    [0.72, 0.05],
    [1, -0.45],
  ].forEach(([at, t]) => metal.addColorStop(at, css(mix(colors, t < 0 ? '#000000' : '#ffffff', Math.abs(t)))));
  ink.strokeStyle = metal;
  ink.lineWidth = 66;
  ink.beginPath();
  ink.arc(0, 0, 240, 0, TAU);
  ink.stroke();
  ink.lineWidth = 4;
  ink.strokeStyle = css(mix(colors, '#000000', 0.55));
  for (const r of [207, 273]) {
    ink.beginPath();
    ink.arc(0, 0, r, 0, TAU);
    ink.stroke();
  }
}

const paintRing = {
  norse(ink, x, y) {
    // ANDVARANAUT, the ring's own name, three times over in Elder Futhark
    band(ink, x, y, PALETTE.yellow);
    const text = 'ANDUARANAUT.'.repeat(3);
    ink.lineWidth = 6;
    ink.strokeStyle = css(mix(PALETTE.red, '#000000', 0.45));
    [...text].forEach((letter, i) => {
      ink.save();
      ink.rotate((i / text.length) * TAU);
      ink.translate(-9, -259);
      for (const stroke of RUNES[letter]) {
        ink.beginPath();
        for (let k = 0; k < stroke.length; k += 2) ink[k ? 'lineTo' : 'moveTo'](stroke[k] * 3.7, stroke[k + 1] * 3.7);
        ink.stroke();
      }
      ink.restore();
    });
    ink.restore();
  },
  arthur(ink, x, y) {
    // the Round Table, with a place for each of twelve knights
    ink.save();
    ink.translate(x, y);
    for (let i = 0; i < 24; i++) {
      ink.fillStyle = css(
        i % 2 ? mix(PALETTE.background, PALETTE.green, 0.5) : mix(PALETTE.background, PALETTE.foreground, DARK ? 0.65 : 0.12),
      );
      ink.beginPath();
      ink.moveTo(0, 0);
      ink.arc(0, 0, 276, (i / 24) * TAU, ((i + 1) / 24) * TAU);
      ink.fill();
    }
    ink.lineWidth = 18;
    ink.strokeStyle = css(PALETTE.yellow);
    ink.beginPath();
    ink.arc(0, 0, 272, 0, TAU);
    ink.stroke();
    for (let i = 0; i < 12; i++) {
      ink.save();
      ink.rotate((i / 12) * TAU);
      ink.translate(0, -232);
      ink.fillStyle = css([PALETTE.red, PALETTE.blue, PALETTE.yellow, PALETTE.magenta][i % 4]);
      ink.strokeStyle = css(mix(PALETTE.background, '#000000', 0.7));
      ink.lineWidth = 5;
      ink.beginPath();
      ink.moveTo(-18, -20);
      ink.lineTo(18, -20);
      ink.lineTo(18, 2);
      ink.quadraticCurveTo(14, 20, 0, 27);
      ink.quadraticCurveTo(-14, 20, -18, 2);
      ink.closePath();
      ink.fill();
      ink.stroke();
      ink.restore();
    }
    ink.fillStyle = css(mix(PALETTE.background, '#000000', DARK ? 0.4 : 0.8));
    ink.beginPath();
    ink.arc(0, 0, 196, 0, TAU);
    ink.fill();
    ink.lineWidth = 8;
    ink.strokeStyle = css(PALETTE.yellow);
    ink.stroke();
    for (const [r, color] of [
      [70, PALETTE.red],
      [40, mix(PALETTE.foreground, '#ffffff', 0.6)],
    ])
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU;
        ink.fillStyle = css(mix(color, '#000000', 0.25));
        ink.beginPath();
        ink.arc(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7, r * 0.5, 0, TAU);
        ink.fill();
      }
    ink.restore();
  },
  greek(ink, x, y) {
    // a Greek key in bronze
    band(ink, x, y, PALETTE.orange);
    ink.lineWidth = 7;
    ink.lineJoin = 'miter';
    ink.strokeStyle = css(mix(PALETTE.background, '#000000', 0.6));
    for (let i = 0; i < 24; i++) {
      ink.save();
      ink.rotate((i / 24) * TAU);
      ink.translate(0, -240);
      ink.beginPath();
      [
        [-31, 21],
        [-24, 21],
        [-24, -21],
        [22, -21],
        [22, 8],
        [-6, 8],
        [-6, -6],
        [8, -6],
      ].forEach(([a, b], k) => ink[k ? 'lineTo' : 'moveTo'](a, b));
      ink.moveTo(-24, 21);
      ink.lineTo(31, 21);
      ink.stroke();
      ink.restore();
    }
    ink.restore();
  },
  beowulf(ink, x, y) {
    // knotwork in steel, around dark water
    band(ink, x, y, mix(PALETTE.muted, PALETTE.foreground, 0.4));
    for (const [w, color] of [
      [20, mix(PALETTE.background, '#000000', 0.6)],
      [11, null],
    ])
      for (const s of [0, 1, 2]) {
        ink.lineWidth = w;
        ink.strokeStyle = css(color ?? [PALETTE.yellow, PALETTE.red, PALETTE.cyan][s]);
        ink.beginPath();
        for (let i = 0; i <= 360; i++) {
          const a = (i / 360) * TAU;
          const r = 240 + 19 * Math.sin(a * 14 + (s * TAU) / 3);
          ink[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
        }
        ink.stroke();
      }
    ink.lineWidth = 4;
    for (let i = 1; i < 6; i++) {
      ink.strokeStyle = css(mix(PALETTE.background, PALETTE.cyan, 0.3));
      ink.beginPath();
      ink.ellipse(0, 30, 34 * i, 22 * i, 0, 0, TAU);
      ink.stroke();
    }
    ink.restore();
  },
};

function paintPlayfield() {
  // 100 pixels to a unit: x from -5 to 6.1, z from -10.6 to 10.9.
  const canvas = document.createElement('canvas');
  const ink = canvas.getContext('2d');
  canvas.width = 1110;
  canvas.height = 2150;
  const mapX = x => (x + 5) * 100;
  const mapZ = z => (z + 10.6) * 100;
  // An old map: the homeland at the player's end, the wild at the top.
  const paper = mix(PALETTE.background, mix(PALETTE.yellow, legend.paper, 0.55), DARK ? 0.17 : 0.3);
  const base = paper;
  const linework = mix(paper, DARK ? PALETTE.yellow : '#000000', DARK ? 0.42 : 0.5);
  const sky = ink.createLinearGradient(0, 0, 0, 2150);
  sky.addColorStop(0, css(mix(paper, legend.top, 0.26)));
  sky.addColorStop(0.42, css(paper));
  sky.addColorStop(1, css(mix(paper, legend.bottom, 0.22)));
  ink.fillStyle = sky;
  ink.fillRect(0, 0, 1110, 2150);
  const dice = i => {
    const v = Math.sin(i * 91.7) * 43758.5;
    return v - Math.floor(v);
  };
  for (let i = 0; i < 240; i++) {
    ink.globalAlpha = 0.05;
    ink.fillStyle = i % 2 ? '#000000' : css(PALETTE.yellow);
    ink.beginPath();
    ink.ellipse(dice(i) * 1110, dice(i + 300) * 2150, 20 + dice(i + 600) * 90, 10 + dice(i + 900) * 50, i, 0, TAU);
    ink.fill();
  }
  ink.globalAlpha = 1;
  ink.lineCap = ink.lineJoin = 'round';
  const line = (...points) => {
    ink.beginPath();
    points.forEach(([x, y], i) => ink[i ? 'lineTo' : 'moveTo'](x, y));
  };
  const glyphs = {
    mountain(s) {
      ink.fillStyle = css(mix(paper, legend.top, 0.25));
      line([-s, s * 0.7], [-s * 0.1, -s], [s, s * 0.7]);
      ink.fill();
      ink.stroke();
      ink.lineWidth = 2.5;
      for (let k = 0; k < 4; k++) {
        line([s * (0.08 + k * 0.17), -s * 0.6 + k * s * 0.3], [s * (0.02 + k * 0.17), s * 0.55]);
        ink.stroke();
      }
    },
    pine(s) {
      ink.fillStyle = css(mix(paper, PALETTE.green, 0.3));
      for (const k of [0.7, 0.2, -0.3]) {
        line([-s * 0.55, s * k], [0, s * (k - 0.8)], [s * 0.55, s * k]);
        ink.closePath();
        ink.fill();
        ink.stroke();
      }
    },
    tree() {
      ink.fillStyle = css(mix(paper, PALETTE.green, 0.35));
      for (const [x, y] of [
        [-20, 0],
        [18, 4],
        [0, -16],
      ]) {
        ink.beginPath();
        ink.arc(x, y, 16, 0, TAU);
        ink.fill();
        ink.stroke();
        line([x, y + 16], [x, y + 28]);
        ink.stroke();
      }
    },
    tower(s) {
      ink.fillStyle = css(mix(paper, PALETTE.foreground, 0.22));
      line(
        [-s * 0.4, s],
        [-s * 0.4, -s * 0.5],
        [-s * 0.55, -s * 0.5],
        [-s * 0.55, -s],
        [-s * 0.2, -s],
        [-s * 0.2, -s * 0.75],
        [s * 0.2, -s * 0.75],
        [s * 0.2, -s],
        [s * 0.55, -s],
        [s * 0.55, -s * 0.5],
        [s * 0.4, -s * 0.5],
        [s * 0.4, s],
      );
      ink.closePath();
      ink.fill();
      ink.stroke();
      line([0, s], [0, s * 0.5]);
      ink.lineWidth = 12;
      ink.stroke();
    },
    column(s) {
      ink.fillStyle = css(mix(paper, PALETTE.foreground, 0.25));
      ink.fillRect(-s * 0.32, -s * 0.8, s * 0.64, s * 1.7);
      ink.strokeRect(-s * 0.32, -s * 0.8, s * 0.64, s * 1.7);
      ink.strokeRect(-s * 0.55, -s, s * 1.1, s * 0.22);
      ink.strokeRect(-s * 0.55, s * 0.85, s * 1.1, s * 0.2);
      ink.lineWidth = 2.5;
      for (const x of [-0.12, 0.12]) {
        line([s * x, -s * 0.7], [s * x, s * 0.8]);
        ink.stroke();
      }
    },
    wave(s) {
      ink.strokeStyle = css(mix(paper, PALETTE.blue, 0.55));
      for (const y of [-12, 8]) {
        ink.beginPath();
        for (let k = 0; k < 3; k++) ink.arc(-s + k * s * 0.8, y, s * 0.4, Math.PI, 0);
        ink.stroke();
      }
    },
  };
  const marks = [];
  for (let i = 0; i < 135; i++) marks.push([-4.7 + dice(i + 40) * 9.5, -9.8 + dice(i + 80) * 18.4, i]);
  for (const [x, z, i] of marks.sort((a, b) => a[1] - b[1])) {
    if (Math.hypot(x - CENTRE_X, z - 2.6) < 3.1) continue;
    ink.lineWidth = 4;
    ink.strokeStyle = css(linework);
    ink.save();
    ink.translate(mapX(x), mapZ(z));
    glyphs[z < 1 || i % 5 === 0 ? legend.high : legend.low](24 + dice(i) * 20);
    ink.restore();
  }
  paintRing[legend.id](ink, mapX(CENTRE_X), mapZ(2.6));
  // Rings under the bumpers and stripes in the lanes.
  for (const [x, z] of BUMPERS)
    for (const [r, t] of [
      [105, 0.45],
      [92, 0],
    ]) {
      ink.fillStyle = css(mix(base, PALETTE.orange, t));
      ink.beginPath();
      ink.arc(mapX(x), mapZ(z), r, 0, TAU);
      ink.fill();
    }
  ink.fillStyle = css(mix(base, '#000000', DARK ? 0.35 : 0.12));
  ink.fillRect(mapX(5.1), mapZ(-6), 100, 1700);
  ink.fillStyle = css(linework);
  for (let z = -4; z < 8; z += 1.2) {
    ink.beginPath();
    ink.moveTo(mapX(5.6), mapZ(z));
    ink.lineTo(mapX(5.85), mapZ(z + 0.4));
    ink.lineTo(mapX(5.85), mapZ(z + 0.6));
    ink.lineTo(mapX(5.6), mapZ(z + 0.2));
    ink.lineTo(mapX(5.35), mapZ(z + 0.6));
    ink.lineTo(mapX(5.35), mapZ(z + 0.4));
    ink.fill();
  }
  // Words beside the lights.
  ink.textAlign = 'center';
  ink.textBaseline = 'middle';
  const word = (text, x, z, size, room) => {
    ink.save();
    ink.translate(mapX(x), mapZ(z));
    ink.font = `900 ${size}px ${SERIF}`;
    ink.font = `900 ${Math.min(size, Math.floor((size * room) / ink.measureText(text).width))}px ${SERIF}`;
    ink.lineWidth = 9;
    ink.strokeStyle = css(paper);
    ink.strokeText(text, 0, 0);
    ink.fillStyle = css(PALETTE.foreground);
    ink.fillText(text, 0, 0);
    ink.restore();
  };
  const big = ZH ? 1.4 : 1;
  word(tale('left'), -2.75, 0.55, 36 * big, 215);
  word(tale('right'), 2.85, 0.55, 36 * big, 215);
  word(tale('hole'), CENTRE_X, ZH ? -0.06 : -0.17, 36 * big, 210);
  word(tale('bonus'), CENTRE_X, 6.72, 36 * big, 330);
  word(tale('saver'), CENTRE_X, 9.2, 32 * big, 260);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

const BUMPERS = [
  [-1.1, -5.9],
  [1.2, -5.9],
  [CENTRE_X, -4.0],
];

function insert(id, x, z, color, shape = 'dot', turn = 0, size = 1) {
  let geometry;
  if (shape === 'arrow') {
    const outline = new THREE.Shape();
    outline.moveTo(0, 0.55);
    outline.lineTo(0.36, -0.05);
    outline.lineTo(0.15, -0.05);
    outline.lineTo(0.15, -0.45);
    outline.lineTo(-0.15, -0.45);
    outline.lineTo(-0.15, -0.05);
    outline.lineTo(-0.36, -0.05);
    geometry = new THREE.ShapeGeometry(outline);
  } else geometry = new THREE.CircleGeometry(0.26, 24);
  const off = mix(color, PALETTE.background, DARK ? 0.72 : 0.6);
  const on = mix(color, '#ffffff', 0.12).multiplyScalar(DARK ? 1.25 : 1);
  const mesh = add(geometry, new THREE.MeshBasicMaterial({ color: off }), x, 0.012, z, scene, false);
  mesh.rotation.set(-Math.PI / 2, 0, turn);
  mesh.scale.setScalar(size);
  inserts[id] = { mesh, off, on, level: 0 };
}

function buildRail(side, points) {
  const flip = x => (side < 0 ? x : across(x));
  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, y, z]) => new THREE.Vector3(flip(x), y, z)),
    false,
    'centripetal',
  );
  const segments = 220;
  const pts = curve.getSpacedPoints(segments);
  const length = curve.getLength();
  const spacing = length / segments;
  const color = side < 0 ? PALETTE.cyan : PALETTE.orange;
  // A clear plastic trough up to the bend, then a steel wireform home.
  const split = pts.findIndex((p, i) => i > 60 && p.z > -6.9);
  const sideways = i => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(segments, i + 1)];
    return new THREE.Vector3(-(b.z - a.z), 0, b.x - a.x).normalize();
  };
  const vertices = [];
  const index = [];
  const cross = [
    [-0.62, 0.55],
    [-0.58, 0.02],
    [0.58, 0.02],
    [0.62, 0.55],
  ];
  for (let i = 0; i <= split; i++) {
    const n = sideways(i);
    for (const [w, h] of cross) vertices.push(pts[i].x + n.x * w, pts[i].y + h, pts[i].z + n.z * w);
    if (i)
      for (let k = 0; k < 3; k++) {
        const a = (i - 1) * 4 + k;
        const b = i * 4 + k;
        index.push(a, b, a + 1, b, b + 1, a + 1);
      }
  }
  const trough = new THREE.BufferGeometry();
  trough.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  trough.setIndex(index);
  trough.computeVertexNormals();
  add(trough, surfaces.clear(color), 0, 0, 0);
  const tube = (from, to, w, h, r, material) => {
    const path = [];
    for (let i = from; i < to; i += 4) {
      const n = sideways(i);
      path.push(new THREE.Vector3(pts[i].x + n.x * w, pts[i].y + h, pts[i].z + n.z * w));
    }
    const n = sideways(to);
    path.push(new THREE.Vector3(pts[to].x + n.x * w, pts[to].y + h, pts[to].z + n.z * w));
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), path.length * 3, r, 8), material);
  };
  const edge = surfaces.plastic(color);
  for (const w of [-0.62, 0.62]) tube(0, split, w, 0.55, 0.045, edge);
  for (const [w, h] of [
    [-0.17, 0],
    [0.17, 0],
    [-0.34, 0.36],
    [0.34, 0.36],
  ])
    tube(split, segments, w, h, 0.032, surfaces.chrome);
  const hoop = new THREE.TorusGeometry(0.36, 0.026, 6, 20, Math.PI);
  for (let i = split + 6; i < segments; i += 12) {
    const m = add(hoop, surfaces.chrome, pts[i].x, pts[i].y + 0.34, pts[i].z);
    const n = sideways(i);
    m.rotation.set(0, Math.atan2(-n.z, n.x), 0);
    m.rotateX(Math.PI);
  }
  for (const i of [Math.floor(split * 0.7), split, Math.floor((split + segments) / 2)])
    add(
      new THREE.CylinderGeometry(0.05, 0.05, pts[i].y, 8),
      surfaces.chrome,
      pts[i].x + sideways(i).x * 0.5,
      pts[i].y / 2,
      pts[i].z + sideways(i).z * 0.5,
    );
  rails.push({ side, pts, ds: spacing, length, split: split * spacing, x: flip(points[0][0]), z: points[0][2] });
}

function buildFlipper(side) {
  const x = CENTRE_X + side * 2.35;
  const z = 7.35;
  const group = new THREE.Group();
  const LENGTH = 2;
  const shape = (big, small) => {
    const s = new THREE.Shape();
    const a = Math.acos((big - small) / LENGTH);
    s.absarc(0, 0, big, a, TAU - a, false);
    s.absarc(LENGTH, 0, small, -a, a, false);
    s.closePath();
    return s;
  };
  const solid = (big, small, h, y, material) => {
    const geometry = new THREE.ExtrudeGeometry(shape(big, small), {
      depth: h,
      bevelEnabled: true,
      bevelSize: 0.02,
      bevelThickness: 0.02,
      bevelSegments: 2,
      curveSegments: 14,
    });
    geometry.rotateX(-Math.PI / 2);
    add(geometry, material, 0, y, 0, group);
  };
  solid(0.24, 0.14, 0.24, 0.14, surfaces.flipBand);
  solid(0.21, 0.11, 0.44, 0.08, surfaces.flipper);
  add(new THREE.CylinderGeometry(0.13, 0.13, 0.14, 16), surfaces.gold, 0, 0.6, 0, group);
  add(new THREE.BoxGeometry(0.1, 0.1, 0.52), surfaces.gold, 0.42, 0.57, 0, group);
  add(new THREE.BoxGeometry(1.25, 0.03, 0.05), surfaces.flipBand, 1.2, 0.56, 0, group);
  group.position.set(x, 0, z);
  scene.add(group);
  flippers.push({ side, x, z, length: LENGTH, angle: 0.49, omega: 0, up: false, group });
}

function buildDrop(name, x, z, facing, color) {
  // A target is a plate across the ball's path; `facing` says which way it looks: up the z axis or left along x.
  const halfWidth = 0.3;
  const flat = facing === 'z';
  const mesh = add(
    new THREE.BoxGeometry(flat ? halfWidth * 2 : 0.14, 0.8, flat ? 0.14 : halfWidth * 2),
    surfaces.plastic(color),
    x,
    0.4,
    z,
  );
  if (flat) {
    // a leaf of the gate, spiked and banded
    for (const k of [-0.2, 0, 0.2]) add(new THREE.ConeGeometry(0.07, 0.26, 5), surfaces.dark, k, 0.5, 0, mesh);
    for (const y of [-0.2, 0.16]) add(new THREE.BoxGeometry(0.6, 0.07, 0.17), surfaces.dark, 0, y, 0, mesh);
  } else {
    // a beacon, lit once its target is down
    add(new THREE.BoxGeometry(0.16, 0.2, 0.34), surfaces.flipper, 0, 0.12, 0, mesh);
    add(new THREE.CylinderGeometry(0.2, 0.12, 0.22, 10), surfaces.dark, 5.1, 0.92, z);
    const flame = new THREE.Group();
    flame.position.set(5.1, 1.02, z);
    scene.add(flame);
    beacons.push(flame);
    add(new THREE.ConeGeometry(0.19, 0.75, 9), new THREE.MeshBasicMaterial({ color: PALETTE.orange }), 0, 0.36, 0, flame, false);
    add(
      new THREE.ConeGeometry(0.11, 0.45, 9),
      new THREE.MeshBasicMaterial({ color: mix(PALETTE.yellow, '#ffffff', 0.4) }),
      0,
      0.24,
      0.12,
      flame,
      false,
    );
  }
  add(new THREE.BoxGeometry(flat ? halfWidth * 2.1 : 0.2, 0.012, flat ? 0.2 : halfWidth * 2.1), surfaces.dark, x, 0.008, z, scene, false);
  const target = { name, x, z, mesh, down: false, y: 0.4 };
  target.collider = flat
    ? seg(x - halfWidth, z, x + halfWidth, z, 0.08, { kind: 'drop', target })
    : seg(x, z - halfWidth, x, z + halfWidth, 0.08, { kind: 'drop', target });
  drops[name].push(target);
}

function label(text, w, h, color, size) {
  const canvas = document.createElement('canvas');
  const ink = canvas.getContext('2d');
  canvas.width = w * 100;
  canvas.height = h * 100;
  ink.font = `900 ${size}px ${SERIF}`;
  ink.font = `900 ${Math.min(size, Math.floor((size * canvas.width * 0.95) / ink.measureText(text).width))}px ${SERIF}`;
  ink.textAlign = 'center';
  ink.textBaseline = 'middle';
  ink.fillStyle = css(color);
  ink.fillText(text, canvas.width / 2, canvas.height / 2);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map, transparent: true }));
}

const FINE = LANG === 'zh' ? 1.5 : 1; // Chinese strokes need more dots than the display's 160 by 40
function buildBackbox() {
  const box = new THREE.Group();
  box.position.set(0.55, 1.1, -11.9);
  box.rotation.x = -0.62;
  add(new THREE.BoxGeometry(12.9, 5.2, 0.9), surfaces.body, 0, 2.6, -0.5, box);
  add(new THREE.BoxGeometry(12.3, 4.7, 0.1), surfaces.dark, 0, 2.6, 0, box);
  for (const x of [-6.3, 6.3]) add(new THREE.CylinderGeometry(0.1, 0.1, 5.2, 12), surfaces.gold, x, 2.6, 0.02, box);
  // The dot-matrix display: a tiny canvas, seen through a mask with a round hole for each dot.
  const canvas = document.createElement('canvas');
  canvas.width = 160 * FINE;
  canvas.height = 40 * FINE;
  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 2.9), new THREE.MeshBasicMaterial({ map: texture }));
  screen.position.set(0, 1.65, 0.07);
  box.add(screen);
  const hole = document.createElement('canvas');
  hole.width = hole.height = 16;
  const ink = hole.getContext('2d');
  ink.fillStyle = '#000';
  ink.fillRect(0, 0, 16, 16);
  ink.globalCompositeOperation = 'destination-out';
  ink.beginPath();
  ink.arc(8, 8, 7, 0, TAU);
  ink.fill();
  const mask = new THREE.CanvasTexture(hole);
  mask.wrapS = mask.wrapT = THREE.RepeatWrapping;
  mask.repeat.set(160 * FINE, 40 * FINE);
  const grille = new THREE.Mesh(screen.geometry, new THREE.MeshBasicMaterial({ map: mask, transparent: true, opacity: 0.75 }));
  grille.position.set(0, 1.65, 0.085);
  box.add(grille);
  scene.add(box);
  dmd = { canvas, c: canvas.getContext('2d'), texture, next: 0, box };
}

// ---- Scenery: a homeland on the left of the table, something wilder on the right -------------------
const FLOOR = -9;
const chance = i => {
  const v = Math.sin(i * 127.1) * 43758.5;
  return v - Math.floor(v);
};

const matte = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.95, flatShading: true, ...extra });
const glowing = color => new THREE.MeshBasicMaterial({ color });
const dusky = (color, amount) => mix(PALETTE.background, color, DARK ? amount : Math.min(1, amount * 2));
const put = (group, geometry, material, x, y, z) => add(geometry, material, x, y, z, group, false);

function land(group, left, right) {
  const geometry = new THREE.PlaneGeometry(170, 120, 110, 80);
  geometry.rotateX(-Math.PI / 2);
  const p = geometry.attributes.position;
  const tints = new Float32Array(p.count * 3);
  const tint = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const wild = clamp((x + 3) / 8, 0, 1);
    p.setY(
      i,
      (Math.sin(x * 0.31 + 1) * Math.cos(z * 0.27) + 0.6 * Math.sin(x * 0.17 - z * 0.23)) * (1 - wild) * 0.8 + chance(i) * wild * 1.5 - 0.8,
    );
    tint
      .copy(left)
      .lerp(right, wild)
      .multiplyScalar(0.86 + chance(i + 9) * 0.28)
      .toArray(tints, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(tints, 3));
  geometry.computeVertexNormals();
  put(group, geometry, matte('#ffffff', { vertexColors: true }), 0, FLOOR, 0);
}

function motes(group, left, right) {
  const COUNT = 220;
  const spots = new Float32Array(COUNT * 3);
  const glow = new Float32Array(COUNT * 3);
  for (let i = 0; i < COUNT; i++) {
    const s = (chance(i + 400) - 0.5) * 50;
    const x = s + Math.sign(s) * 10;
    spots.set([x, chance(i + 700) * 14 - 8, (chance(i + 900) - 0.5) * 40], i * 3);
    new THREE.Color(x < 0 ? left : right).toArray(glow, i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(spots, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(glow, 3));
  legend.dust = new THREE.Points(geometry, new THREE.PointsMaterial({ vertexColors: true, size: 0.17, transparent: true, opacity: 0.85 }));
  group.add(legend.dust);
}

function trees(group, kind, count, x0, x1, color, clear = []) {
  const leaf = matte(color);
  const bark = matte(dusky(PALETTE.orange, 0.22));
  const round = new THREE.IcosahedronGeometry(1.25, 1);
  const cone = new THREE.ConeGeometry(1, 2, 8);
  const trunk = new THREE.CylinderGeometry(0.14, 0.24, 2.4, 7);
  for (let i = 0; i < count; i++) {
    const x = lerp(x0, x1, chance(i + x0));
    const z = -18 + chance(i + 50 + x0) * 34;
    const s = 0.7 + chance(i + 90) * 0.9;
    if (clear.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r)) continue;
    const tree = new THREE.Group();
    tree.position.set(x, FLOOR, z);
    tree.scale.setScalar(s);
    tree.rotation.y = i;
    group.add(tree);
    put(tree, trunk, bark, 0, 0.8, 0);
    if (kind === 'round') put(tree, round, leaf, 0, 2.7, 0);
    if (kind === 'pine')
      for (const [y, w] of [
        [1.6, 1.3],
        [2.7, 1],
        [3.7, 0.65],
      ])
        put(tree, cone, leaf, 0, y, 0).scale.set(w, 0.85, w);
    if (kind === 'cypress') put(tree, cone, leaf, 0, 3, 0).scale.set(0.62, 2.3, 0.62);
    if (kind === 'dead') {
      put(tree, trunk, bark, 0, 2.6, 0).scale.set(0.7, 0.9, 0.7);
      for (const side of [-1, 1]) {
        const b = put(tree, trunk, bark, side * 0.65, 2.7 + side * 0.4, 0);
        b.scale.set(0.5, 0.7, 0.5);
        b.rotation.z = -side * 0.9;
      }
    }
  }
}

function pool(group, x, z, r, color) {
  const shape = new THREE.Shape();
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * TAU;
    const k = r * (1 + 0.12 * Math.sin(a * 3 + x) + 0.06 * Math.sin(a * 5));
    shape[i ? 'lineTo' : 'moveTo'](Math.cos(a) * k, Math.sin(a) * k);
  }
  put(
    group,
    new THREE.ShapeGeometry(shape),
    new THREE.MeshStandardMaterial({ color, roughness: 0.25, metalness: 0.2, emissive: color, emissiveIntensity: 0.15 }),
    x,
    FLOOR + 0.95,
    z,
  ).rotation.x = -Math.PI / 2;
  for (let i = 1; i < 4; i++) {
    const ripple = put(
      group,
      new THREE.RingGeometry(r * i * 0.22, r * i * 0.22 + 0.07, 40),
      glowing(mix(color, '#ffffff', 0.25)),
      x + r * 0.1,
      FLOOR + 0.97,
      z,
    );
    ripple.rotation.x = -Math.PI / 2;
  }
}

const lavaColor = () => mix(mix(PALETTE.orange, PALETTE.red, 0.45), '#000000', DARK ? 0.3 : 0);
function volcano(group, x, z) {
  const lava = glowing(lavaColor());
  const cone = new THREE.CylinderGeometry(1.9, 10.5, 11, 26, 9, true);
  const p = cone.attributes.position;
  const bulge = (a, h) => 1 + 0.13 * h * Math.sin(a * 7) + 0.06 * Math.sin(a * 13 + h * 9);
  for (let i = 0; i < p.count; i++) {
    const k = bulge(Math.atan2(p.getZ(i), p.getX(i)), (5.5 - p.getY(i)) / 11);
    p.setX(i, p.getX(i) * k);
    p.setZ(i, p.getZ(i) * k);
  }
  cone.computeVertexNormals();
  put(group, cone, matte(dusky(mix(PALETTE.muted, PALETTE.red, 0.35), 0.5)), x, FLOOR + 5, z);
  put(group, new THREE.CircleGeometry(1.95, 24), lava, x, FLOOR + 10.1, z).rotation.x = -Math.PI / 2;
  const stream = (points, r) =>
    put(group, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(q => new THREE.Vector3(...q))), 40, r, 7), lava, 0, 0, 0);
  for (const a of [0.7, 1.7, 2.6, 3.6])
    stream(
      [0, 1, 2, 3, 4, 5].map(k => {
        const b = a + Math.sin(k * 2 + a) * 0.13;
        const h = k * 0.2;
        const r = (1.9 + 8.6 * h) * bulge(b, h) + 0.08;
        return [x + Math.cos(b) * r, FLOOR + 10.5 - k * 2.2, z + Math.sin(b) * r];
      }),
      0.15,
    );
  stream(
    [
      [x - 3, -8.7, z + 10],
      [x - 7, -8.3, z + 13],
      [x - 5, -8.3, z + 17],
      [x - 9, -8.3, z + 20],
      [x - 8, -8.3, z + 25],
    ],
    0.25,
  );
}

function dragon(group, x, y, z, size, color) {
  const beast = new THREE.Group();
  beast.position.set(x, y, z);
  beast.scale.setScalar(size);
  beast.rotation.y = -0.3;
  group.add(beast);
  const hide = matte(color);
  const spine = matte(mix(color, '#000000', 0.5));
  const ball = new THREE.IcosahedronGeometry(1, 1);
  const thorn = new THREE.ConeGeometry(0.22, 0.8, 4);
  const segments = 78;
  const path = new THREE.CatmullRomCurve3(
    [
      [4.8, 0.2, 2.6],
      [1.5, 0.3, 4.4],
      [-3, 0.4, 3],
      [-4, 0.5, -0.8],
      [-1.4, 0.7, -3.6],
      [2.4, 0.9, -2.8],
      [3.4, 1.1, 0],
      [1.4, 1.6, 1.9],
      [-0.8, 2.6, 1.2],
      [-0.9, 3.8, 1.2],
      [-0.3, 4.3, 2.4],
    ].map(p => new THREE.Vector3(...p)),
  );
  const point = new THREE.Vector3();
  for (let i = 0; i < segments; i++) {
    const t = i / (segments - 1);
    const w = t < 0.62 ? lerp(0.12, 1, t / 0.62) : lerp(1, 0.55, (t - 0.62) / 0.38);
    path.getPointAt(t, point);
    put(beast, ball, hide, point.x, point.y, point.z).scale.setScalar(w);
    if (i % 3 === 0 && i > 10) put(beast, thorn, spine, point.x, point.y + w * 1.08, point.z).scale.setScalar(0.5 + w * 0.6);
  }
  const head = new THREE.Group();
  head.position.copy(point);
  head.rotation.x = 0.25;
  head.scale.setScalar(1.35);
  beast.add(head);
  put(head, ball, hide, 0, 0, 0).scale.set(0.72, 0.55, 0.85);
  put(head, new THREE.CylinderGeometry(0.3, 0.52, 1.25, 7), hide, 0, -0.1, 0.95).rotation.x = Math.PI / 2;
  for (const side of [-1, 1]) {
    put(head, new THREE.SphereGeometry(0.15, 10, 8), glowing(PALETTE.yellow), side * 0.4, 0.34, 0.5);
    put(head, new THREE.SphereGeometry(0.08, 8, 6), glowing(lavaColor()), side * 0.16, 0.15, 1.5);
    const horn = put(head, new THREE.ConeGeometry(0.15, 1.2, 6), spine, side * 0.42, 0.55, -0.7);
    horn.rotation.x = -1;
    const wing = new THREE.Shape(
      [
        [0, 0],
        [1.6, 2.7],
        [4.6, 2.2],
        [3.7, 0.9],
        [2.9, 1],
        [2.3, -0.1],
        [1.3, 0.3],
      ].map(p => new THREE.Vector2(...p)),
    );
    const sail = put(
      beast,
      new THREE.ShapeGeometry(wing),
      matte(mix(color, PALETTE.red, 0.35), { side: THREE.DoubleSide }),
      side < 0 ? -1.6 : 2.4,
      1.7,
      -2.4,
    );
    sail.scale.x = side;
    sail.rotation.x = -0.9;
  }
}

function hoard(group, x, y, z, r) {
  const coins = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 10), surfaces.gold, 150);
  const o = new THREE.Object3D();
  for (let i = 0; i < 150; i++) {
    const a = chance(i) * TAU;
    const d = Math.sqrt(chance(i + 30)) * r;
    o.position.set(x + Math.cos(a) * d, y + (1 - d / r) * r * 0.3 + 0.1, z + Math.sin(a) * d);
    o.rotation.set(chance(i + 60) - 0.5, 0, chance(i + 80) - 0.5);
    o.updateMatrix();
    coins.setMatrixAt(i, o.matrix);
  }
  group.add(coins);
}

function rocks(group, count, color, clear) {
  const rock = matte(color);
  const shape = new THREE.ConeGeometry(0.8, 3.2, 5);
  for (let i = 0; i < count; i++) {
    const x = 11.5 + chance(i + 200) * 34;
    const z = -19 + chance(i + 260) * 36;
    const s = 0.6 + chance(i + 300) * 1.4;
    if (clear.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r)) continue;
    const spike = put(group, shape, rock, x, FLOOR + s, z);
    spike.scale.setScalar(s);
    spike.rotation.set(chance(i) * 0.4 - 0.2, i, chance(i + 5) * 0.4 - 0.2);
  }
}

// A long building under a pitched roof, its gable toward the player.
function hall(group, x, z, w, h, long, roof, wood, turn = 0) {
  const house = new THREE.Group();
  house.position.set(x, FLOOR - 0.2, z);
  house.rotation.y = turn;
  group.add(house);
  const gable = (width, height, depth, material, y, zz) => {
    const g = new THREE.ExtrudeGeometry(
      new THREE.Shape(
        [
          [-width / 2, 0],
          [width / 2, 0],
          [0, height],
        ].map(p => new THREE.Vector2(...p)),
      ),
      { depth, bevelEnabled: false },
    );
    return put(house, g, material, 0, y, zz);
  };
  put(house, new THREE.BoxGeometry(w * 0.86, h * 0.5, long * 0.94), wood, 0, h * 0.25, 0);
  gable(w * 1.1, h, long, roof, h * 0.36, -long / 2);
  gable(w * 0.8, h * 0.72, 0.1, wood, h * 0.42, long / 2);
  for (const side of [-1, 1]) {
    const beam = put(house, new THREE.BoxGeometry(0.22, h * 0.75, 0.3), wood, side * 0.28, h * 1.5, long / 2);
    beam.rotation.z = -side * 0.55;
  }
  put(
    house,
    new THREE.BoxGeometry(w * 0.2, h * 0.42, 0.2),
    glowing(mix(PALETTE.yellow, PALETTE.orange, 0.3)),
    0,
    h * 0.23,
    long * 0.47 + 0.1,
  );
  return house;
}

const SCENES = {
  norse(group) {
    land(group, dusky(PALETTE.green, 0.14), dusky(PALETTE.red, 0.05));
    const turf = matte(dusky(PALETTE.green, 0.32));
    const wood = matte(dusky(PALETTE.orange, 0.4));
    const homes = [
      [-16.5, -6, 5],
      [-26, -9, 6],
      [-15.5, 4, 4.4],
      [-25.5, 2, 5],
    ];
    homes.forEach(([x, z, w], i) => hall(group, x, z, w, w * 0.62, w * 1.4, turf, wood, 0.3 - i * 0.22));
    trees(
      group,
      'pine',
      34,
      -11.5,
      -44,
      dusky(PALETTE.cyan, 0.26),
      homes.map(([x, z, w]) => [x, z, w]),
    );
    [PALETTE.red, PALETTE.orange, PALETTE.yellow, PALETTE.green, PALETTE.blue, PALETTE.magenta].forEach((color, i) => {
      const arc = put(group, new THREE.TorusGeometry(10 - i * 0.55, 0.27, 8, 60, Math.PI), glowing(dusky(color, 0.6)), -23, FLOOR, -16);
      arc.rotation.x = -0.35;
    });
    volcano(group, 27, -12);
    rocks(group, 34, dusky(PALETTE.red, 0.04).lerp(new THREE.Color('#000000'), 0.35), [
      [27, -12, 11],
      [17, 4, 7],
    ]);
    hoard(group, 17, FLOOR + 0.6, 4, 4.6);
    dragon(group, 17, FLOOR + 1.2, 4, 0.92, dusky(PALETTE.green, 0.5));
    motes(group, mix(PALETTE.foreground, '#ffffff', 0.4), PALETTE.orange);
  },
  arthur(group) {
    land(group, dusky(PALETTE.green, 0.17), dusky(PALETTE.green, 0.1));
    const stone = matte(dusky(PALETTE.foreground, 0.42));
    const roof = matte(dusky(PALETTE.blue, 0.65));
    const castle = new THREE.Group();
    castle.position.set(-21, FLOOR, -7);
    castle.rotation.y = 0.25;
    group.add(castle);
    put(castle, new THREE.CylinderGeometry(9, 10.5, 1.6, 18), matte(dusky(PALETTE.green, 0.26)), 0, 0.3, 0);
    const turret = (x, z, r, h) => {
      put(castle, new THREE.CylinderGeometry(r, r * 1.1, h, 12), stone, x, 1 + h / 2, z);
      put(castle, new THREE.CylinderGeometry(r * 1.2, r * 1.2, 0.5, 12), stone, x, 1 + h, z);
      put(castle, new THREE.ConeGeometry(r * 1.25, r * 2.2, 12), roof, x, 1.2 + h + r * 1.1, z);
      put(castle, new THREE.BoxGeometry(0.9, 0.5, 0.06), surfaces.plastic(PALETTE.red), x + 0.45, 1.6 + h + r * 2.4, z);
      put(castle, new THREE.CylinderGeometry(0.04, 0.04, 1.4, 5), surfaces.gold, x, 1.4 + h + r * 2.3, z);
      put(castle, new THREE.BoxGeometry(0.3, 0.7, 0.2), glowing(PALETTE.yellow), x, 1 + h * 0.6, z + r * 1.03);
    };
    for (const x of [-5, 5]) for (const z of [-4.5, 4.5]) turret(x, z, 1.2, 4);
    turret(0, -1.2, 1.9, 6.5);
    turret(-2.4, 0.4, 1, 5);
    turret(2.4, 0.4, 1, 5.4);
    for (const s of [-1, 1]) {
      put(castle, new THREE.BoxGeometry(10, 2.8, 0.8), stone, 0, 2.2, s * 4.5);
      put(castle, new THREE.BoxGeometry(0.8, 2.8, 9), stone, s * 5, 2.2, 0);
      for (let i = -4; i < 5; i++) put(castle, new THREE.BoxGeometry(0.5, 0.5, 0.9), stone, i, 3.8, s * 4.5);
    }
    put(castle, new THREE.BoxGeometry(1.8, 2.2, 0.3), matte(dusky(PALETTE.orange, 0.3)), 0, 1.9, 4.9);
    trees(group, 'round', 34, -11.5, -44, dusky(PALETTE.green, 0.28), [[-21, -7, 11]]);
    // The Lady's hand, the sword, and the isle of apples beyond.
    pool(group, 23, -5, 9.5, dusky(PALETTE.blue, 0.42));
    const arm = new THREE.Group();
    arm.position.set(19.5, FLOOR + 0.8, -3);
    arm.rotation.z = 0.12;
    group.add(arm);
    put(arm, new THREE.CylinderGeometry(0.42, 0.75, 3, 12), matte(mix(PALETTE.foreground, '#ffffff', 0.6)), 0, 1.3, 0);
    put(arm, new THREE.SphereGeometry(0.5, 14, 10), matte(mix(PALETTE.orange, '#ffffff', 0.55)), 0, 3, 0);
    put(arm, new THREE.CylinderGeometry(0.13, 0.13, 1.5, 8), surfaces.gold, 0, 3.2, 0);
    put(arm, new THREE.BoxGeometry(2.2, 0.24, 0.3), surfaces.gold, 0, 4, 0);
    put(arm, new THREE.SphereGeometry(0.24, 10, 8), surfaces.gold, 0, 2.4, 0);
    const blade = put(arm, new THREE.CylinderGeometry(0.08, 0.36, 5.2, 4), surfaces.chrome, 0, 6.6, 0);
    blade.scale.z = 0.35;
    put(
      group,
      new THREE.SphereGeometry(3.2, 18, 8, 0, TAU, 0, Math.PI / 2),
      matte(dusky(PALETTE.green, 0.4)),
      28,
      FLOOR + 0.6,
      -9,
    ).scale.y = 0.4;
    for (const [x, z] of [
      [27, -9],
      [29, -10],
      [28.5, -7.6],
    ]) {
      put(group, new THREE.IcosahedronGeometry(1, 1), matte(dusky(PALETTE.red, 0.5)), x, FLOOR + 3, z);
    }
    const henge = new THREE.BoxGeometry(0.9, 3, 0.6);
    const lintel = new THREE.BoxGeometry(2.7, 0.5, 0.7);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU;
      const m = put(group, henge, stone, 19 + Math.cos(a) * 4, FLOOR + 1.4, 10 + Math.sin(a) * 4);
      m.rotation.y = -a + Math.PI / 2;
      if (i % 2 === 0) {
        const b = a + TAU / 20;
        const l = put(group, lintel, stone, 19 + Math.cos(b) * 3.9, FLOOR + 3.1, 10 + Math.sin(b) * 3.9);
        l.rotation.y = -b + Math.PI / 2;
      }
    }
    trees(group, 'round', 22, 11.5, 44, dusky(PALETTE.cyan, 0.24), [
      [23, -5, 12],
      [19, 10, 6],
    ]);
    motes(group, PALETTE.yellow, mix(PALETTE.cyan, '#ffffff', 0.4));
  },
  greek(group) {
    land(group, dusky(mix(PALETTE.yellow, PALETTE.green, 0.5), 0.15), dusky(PALETTE.orange, 0.07));
    const marble = matte(dusky(mix(PALETTE.foreground, '#ffffff', 0.5), 0.55), { flatShading: false });
    const tile = matte(dusky(PALETTE.orange, 0.42));
    const column = new THREE.LatheGeometry(
      [
        [0, 0],
        [0.5, 0],
        [0.5, 0.2],
        [0.36, 0.3],
        [0.3, 3.4],
        [0.5, 3.6],
        [0.5, 3.8],
        [0, 3.8],
      ].map(p => new THREE.Vector2(...p)),
      14,
    );
    const temple = (x, z, s, turn) => {
      const building = new THREE.Group();
      building.position.set(x, FLOOR, z);
      building.scale.setScalar(s);
      building.rotation.y = turn;
      group.add(building);
      for (let i = 0; i < 3; i++) put(building, new THREE.BoxGeometry(9 - i * 0.7, 0.4, 12 - i * 0.7), marble, 0, 0.4 + i * 0.4, 0);
      for (let i = 0; i < 5; i++) for (const s2 of [-1, 1]) put(building, column, marble, i * 1.6 - 3.2, 1.4, s2 * 4.6);
      for (let i = 1; i < 6; i++) for (const s2 of [-1, 1]) put(building, column, marble, s2 * 3.2, 1.4, i * 1.53 - 4.6);
      put(building, new THREE.BoxGeometry(8, 0.7, 11), marble, 0, 5.5, 0);
      put(building, new THREE.BoxGeometry(4.6, 3.6, 7), tile, 0, 3.2, 0);
      const g = new THREE.ExtrudeGeometry(
        new THREE.Shape(
          [
            [-4.3, 0],
            [4.3, 0],
            [0, 2],
          ].map(p => new THREE.Vector2(...p)),
        ),
        { depth: 11.4, bevelEnabled: false },
      );
      put(building, g, tile, 0, 5.85, -5.7);
      const f = new THREE.ShapeGeometry(
        new THREE.Shape(
          [
            [-3.6, 0.2],
            [3.6, 0.2],
            [0, 1.8],
          ].map(p => new THREE.Vector2(...p)),
        ),
      );
      put(building, f, marble, 0, 5.85, 5.75);
    };
    temple(-22, -8, 1, 0.35);
    temple(-16, 5, 0.42, -0.2);
    trees(group, 'cypress', 26, -11.5, -44, dusky(PALETTE.green, 0.28), [
      [-22, -8, 9],
      [-16, 5, 4],
    ]);
    volcano(group, 27, -12);
    // The smith's anvil, with the bolt still hot on it.
    const iron = matte(dusky(PALETTE.muted, 0.75));
    const anvil = new THREE.Group();
    anvil.position.set(17, FLOOR + 0.4, 3);
    anvil.rotation.y = 0.35;
    anvil.scale.setScalar(1.15);
    group.add(anvil);
    put(anvil, new THREE.BoxGeometry(4.2, 0.9, 3), iron, 0, 0.4, 0);
    put(anvil, new THREE.CylinderGeometry(0.9, 1.5, 1.8, 8), iron, 0, 1.6, 0);
    put(anvil, new THREE.BoxGeometry(5, 1.1, 2.3), iron, 0, 2.9, 0);
    put(anvil, new THREE.ConeGeometry(1, 2.8, 10), iron, -3.8, 2.95, 0).rotation.z = Math.PI / 2;
    const bolt = new THREE.ShapeGeometry(
      new THREE.Shape(
        [
          [-2.2, 0.1],
          [0.2, 0.9],
          [0, 0.25],
          [2.3, 0.2],
          [-0.2, -0.8],
          [0, -0.15],
        ].map(p => new THREE.Vector2(...p)),
      ),
    );
    put(anvil, bolt, glowing(mix(PALETTE.yellow, '#ffffff', 0.35)), 0, 3.5, 0).rotation.x = -Math.PI / 2;
    const hammer = new THREE.Group();
    hammer.position.set(4.3, 0.6, 1.6);
    hammer.rotation.set(0.2, 0.5, -0.45);
    anvil.add(hammer);
    put(hammer, new THREE.CylinderGeometry(0.2, 0.24, 5, 8), tile, 0, 2.2, 0);
    put(hammer, new THREE.BoxGeometry(2.6, 1.3, 1.3), iron, 0, 4.7, 0);
    for (let i = 0; i < 7; i++) {
      const c = put(group, column, marble, 12.5 + chance(i + 3) * 16, FLOOR + 0.3, 8 + chance(i + 13) * 8);
      if (i % 2) {
        c.rotation.z = 1.5;
        c.rotation.y = i;
        c.position.y += 0.4;
      } else c.scale.y = 0.4 + chance(i) * 0.6;
    }
    rocks(group, 26, dusky(PALETTE.orange, 0.06).lerp(new THREE.Color('#000000'), 0.3), [
      [27, -12, 11],
      [17, 3, 7],
      [20, 12, 9],
    ]);
    motes(group, PALETTE.yellow, PALETTE.orange);
  },
  beowulf(group) {
    land(group, dusky(PALETTE.foreground, 0.13), dusky(PALETTE.magenta, 0.05));
    const wood = matte(dusky(PALETTE.orange, 0.36));
    const thatch = matte(dusky(PALETTE.yellow, 0.55));
    const heorot = hall(group, -23, -8, 8.5, 5.2, 13, thatch, wood, 0.35);
    for (const s of [-1, 1])
      for (const [dx, dy, tilt, h] of [
        [0.9, 8.6, 0.7, 2.4],
        [1.7, 9.5, 0.1, 1.5],
        [1.1, 9.4, -0.2, 1.3],
      ]) {
        const antler = put(heorot, new THREE.ConeGeometry(0.17, h, 6), surfaces.gold, s * dx, dy - 0.6, 6.5);
        antler.rotation.z = -s * tilt;
      }
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * TAU;
      if (Math.abs(a - 1.4) < 0.25) continue;
      put(group, new THREE.CylinderGeometry(0.2, 0.24, 2.2, 6), wood, -23 + Math.cos(a) * 9.6, FLOOR + 0.8, -8 + Math.sin(a) * 9.6);
    }
    pool(group, -16, 7, 5.2, dusky(PALETTE.blue, 0.34));
    const ship = new THREE.Group();
    ship.position.set(-15, FLOOR + 1.1, 5);
    ship.rotation.y = 0.5;
    group.add(ship);
    const hull = put(ship, new THREE.SphereGeometry(1, 20, 10, 0, TAU, Math.PI / 2, Math.PI / 2), wood, 0, 0.8, 0);
    hull.scale.set(3.9, 1.2, 1.1);
    hull.material.side = THREE.DoubleSide;
    for (const s of [-1, 1]) {
      put(ship, new THREE.TorusGeometry(1.1, 0.17, 7, 16, 1.9), wood, s * 3, 1.5, 0).rotation.z = s > 0 ? -1.2 : 2.4;
      for (let i = -2; i < 3; i++)
        put(
          ship,
          new THREE.CylinderGeometry(0.34, 0.34, 0.1, 14),
          surfaces.plastic(i % 2 ? PALETTE.red : PALETTE.yellow),
          i * 0.95,
          0.8,
          s * 1.05,
        ).rotation.x = Math.PI / 2;
    }
    put(ship, new THREE.CylinderGeometry(0.08, 0.1, 4.4, 7), wood, 0, 2.6, 0);
    const sail = put(
      ship,
      new THREE.PlaneGeometry(3, 2.3, 6, 1),
      matte(dusky(PALETTE.red, 0.65), { side: THREE.DoubleSide }),
      0,
      3.4,
      0.12,
    );
    sail.rotation.x = -0.3;
    trees(group, 'pine', 26, -11.5, -44, dusky(PALETTE.cyan, 0.24), [
      [-23, -8, 11],
      [-16, 7, 6],
    ]);
    // The barrow and its keeper, above the black water.
    put(
      group,
      new THREE.SphereGeometry(8, 26, 10, 0, TAU, 0, Math.PI / 2),
      matte(dusky(PALETTE.green, 0.17)),
      24,
      FLOOR - 0.4,
      -8,
    ).scale.y = 0.38;
    for (const s of [-1, 1])
      put(group, new THREE.BoxGeometry(0.8, 2.8, 0.9), matte(dusky(PALETTE.foreground, 0.35)), 22 + s * 1.4, FLOOR + 1.2, -0.2);
    put(group, new THREE.BoxGeometry(4.4, 0.7, 1), matte(dusky(PALETTE.foreground, 0.35)), 22, FLOOR + 2.8, -0.2);
    put(group, new THREE.BoxGeometry(2, 2.4, 0.4), glowing(mix(PALETTE.yellow, '#000000', 0.35)), 22, FLOOR + 1.1, -0.3);
    hoard(group, 23.5, FLOOR + 2.7, -8, 5);
    dragon(group, 23.5, FLOOR + 3, -8, 1.05, dusky(PALETTE.red, 0.6));
    pool(group, 20, 8, 6.8, dusky(PALETTE.cyan, 0.2));
    for (const s of [-0.5, 0.5]) put(group, new THREE.SphereGeometry(0.3, 12, 8), glowing(PALETTE.green), 19 + s, FLOOR + 1.5, 7.5);
    put(group, new THREE.SphereGeometry(1.15, 14, 8, 0, TAU, 0, Math.PI / 2), matte(dusky(PALETTE.muted, 0.35)), 19, FLOOR + 0.9, 6.9);
    trees(group, 'dead', 30, 11.5, 44, dusky(PALETTE.muted, 0.3), [
      [24, -8, 9],
      [20, 8, 7.5],
    ]);
    motes(group, mix(PALETTE.foreground, '#ffffff', 0.6), PALETTE.green);
  },
};

// ---- The four legends: everything that differs from one to the next except the scenery ------------
const TALES = [
  {
    id: 'norse',
    paper: PALETTE.orange,
    top: PALETTE.red,
    bottom: PALETTE.green,
    deck: PALETTE.orange,
    high: 'mountain',
    low: 'pine',
    horn: 0.8,
  },
  {
    id: 'arthur',
    paper: PALETTE.blue,
    top: PALETTE.blue,
    bottom: PALETTE.green,
    deck: PALETTE.blue,
    high: 'tower',
    low: 'tree',
    horn: 1.2,
  },
  {
    id: 'greek',
    paper: PALETTE.cyan,
    top: PALETTE.orange,
    bottom: PALETTE.blue,
    deck: PALETTE.cyan,
    high: 'column',
    low: 'wave',
    horn: 1.5,
  },
  {
    id: 'beowulf',
    paper: PALETTE.magenta,
    top: PALETTE.magenta,
    bottom: PALETTE.cyan,
    deck: PALETTE.magenta,
    high: 'pine',
    low: 'wave',
    horn: 0.6,
  },
];
let legend = TALES[saved.get('tale', 0)] ?? TALES[0];
let fieldMaterial;
const tale = key => say(`${legend.id}_${key}`); // what this legend calls something

function applyTale(index) {
  legend = TALES[(index + TALES.length) % TALES.length];
  saved.set('tale', TALES.indexOf(legend));
  if (!legend.parts) {
    // made the first time a legend is chosen, then kept
    legend.map = paintPlayfield();
    legend.group = new THREE.Group();
    scene.add(legend.group);
    legend.eyes = [];
    SCENES[legend.id](legend.group);
    buildCentre(legend.group);
    const loose = new Set([legend.sword, ...legend.eyes.flatMap(e => [e.iris, e.pupil])]);
    legend.group.traverse(o => {
      if (o.material?.vertexColors) loose.add(o);
    });
    fuse(legend.group, loose);
    const logo = label(tale('name'), 11.5, 1.7, mix(PALETTE.yellow, '#ffffff', 0.35), 124);
    logo.position.set(0, 4.05, 0.1);
    dmd.box.add(logo);
    const art = new THREE.Mesh(new THREE.PlaneGeometry(12.3, 1.8), new THREE.MeshBasicMaterial({ map: skyline() }));
    art.position.set(0, 4.05, 0.07);
    dmd.box.add(art);
    const sign = label(
      tale('apron'),
      8.4,
      0.7,
      DARK ? mix(PALETTE.yellow, '#ffffff', 0.25) : mix(PALETTE.foreground, '#000000', 0.35),
      ZH ? 54 : 46,
    );
    sign.rotation.x = -Math.PI / 2;
    sign.position.set(CENTRE_X, 0.965, 10.25);
    scene.add(sign);
    legend.parts = [legend.group, logo, art, sign];
  }
  for (const other of TALES) for (const part of other.parts ?? []) part.visible = other === legend;
  fieldMaterial.map = legend.map;
  fieldMaterial.needsUpdate = true;
  surfaces.deck.color.copy(mix(mix(PALETTE.background, legend.deck, DARK ? 0.24 : 0.45), '#000000', DARK ? 0.1 : 0.25));
  surfaces.body.color.copy(mix(PALETTE.background, DARK ? legend.deck : PALETTE.foreground, DARK ? 0.12 : 0.25));
  $('tale-name').textContent = tale('name');
  $('tale-goal').textContent = tale('goal');
  for (const button of document.querySelectorAll('.tales button')) {
    const on = +button.dataset.tale === TALES.indexOf(legend);
    button.classList.toggle('on', on);
    button.setAttribute('aria-pressed', on);
  }
  if (game.ball) tell(sentences([tale('name'), tale('goal')], LANG));
}

for (const row of document.querySelectorAll('.tales'))
  TALES.forEach((tale, i) => {
    const button = document.createElement('button');
    button.dataset.tale = i;
    button.textContent = say(`${tale.id}_pick`);
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => {
      _unlockSound();
      applyTale(i);
      play('clack', 0.5);
    });
    row.append(button);
  });
// Arrows choose on the title screen. Everywhere else only the numbers do, since the arrows are the flippers.
// Every legend shares one table, so a switch mid-round keeps the ball, the score and the progress.
function screenInput(key) {
  const number = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(key);
  if (key === 's' && state !== 'paused') {
    chooseSpeed(speed + 1);
    return true;
  }
  const step = state !== 'title' ? 0 : ACTIONS.left.includes(key) ? -1 : ACTIONS.right.includes(key) ? 1 : 0;
  if (number < 0 && !step) return false;
  applyTale(number >= 0 ? number : TALES.indexOf(legend) + step);
  play('clack', 0.5);
  return true;
}

function skyline() {
  const canvas = document.createElement('canvas');
  const ink = canvas.getContext('2d');
  canvas.width = 1230;
  canvas.height = 180;
  const dusk = ink.createLinearGradient(0, 0, 0, 180);
  dusk.addColorStop(0, css(mix(legend.top, '#000000', 0.9)));
  dusk.addColorStop(1, css(mix(legend.top, '#000000', 0.45)));
  ink.fillStyle = dusk;
  ink.fillRect(0, 0, 1230, 180);
  ink.fillStyle = css(mix(legend.top, '#000000', 0.93));
  ink.beginPath();
  ink.moveTo(0, 180);
  if (legend.id === 'arthur')
    for (let i = 0; i < 21; i++) {
      const x = i * 60;
      const h = 60 + ((i * 47) % 70);
      for (const [dx, y] of [
        [0, 120],
        [8, 120],
        [8, 180 - h],
        [22, 150 - h],
        [36, 180 - h],
        [36, 120],
        [60, 120],
      ])
        ink.lineTo(x + dx, y);
    }
  else if (legend.id === 'beowulf') for (let x = 0; x <= 1230; x += 6) ink.lineTo(x, 120 + 14 * Math.sin(x / 24) + 8 * Math.sin(x / 11));
  else {
    for (let i = 0; i <= 41; i++) ink.lineTo(i * 30, 150 - (i % 2 ? 18 + ((i * 29) % 40) : 0));
  }
  ink.lineTo(1230, 180);
  ink.fill();
  if (legend.id === 'norse' || legend.id === 'greek') {
    ink.beginPath();
    ink.moveTo(395, 180);
    ink.lineTo(580, 24);
    ink.lineTo(650, 24);
    ink.lineTo(835, 180);
    ink.fill();
    ink.fillStyle = css(PALETTE.orange);
    ink.beginPath();
    ink.ellipse(615, 24, 35, 6, 0, 0, TAU);
    ink.fill();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

// ---- The centrepiece: an eye, or a pair of them, that follows the ball; or a sword that points to it.
function eyeTexture(kind) {
  const canvas = document.createElement('canvas');
  const ink = canvas.getContext('2d');
  canvas.width = canvas.height = 512;
  ink.translate(256, 256);
  const white = '#ffffff';
  const skin = kind === 'dragon' ? PALETTE.green : PALETTE.orange;
  if (kind !== 'grendel') {
    ink.save();
    ink.beginPath();
    ink.arc(0, 0, 250, 0, TAU);
    ink.clip();
    ink.fillStyle = css(mix(skin, '#000000', 0.72));
    ink.fillRect(-256, -256, 512, 512);
    if (kind === 'dragon')
      for (let row = 0; row < 15; row++)
        for (let i = 0; i < 14; i++) {
          const x = i * 42 - 280 + (row % 2) * 21;
          const y = row * 36 - 260;
          ink.fillStyle = css(mix(skin, '#000000', 0.42 + ((i * 7 + row * 3) % 5) * 0.07));
          ink.strokeStyle = css(mix(skin, '#000000', 0.85));
          ink.lineWidth = 5;
          ink.beginPath();
          ink.arc(x, y, 25, 0, Math.PI);
          ink.lineTo(x, y - 20);
          ink.closePath();
          ink.fill();
          ink.stroke();
        }
    else {
      ink.strokeStyle = css(mix(skin, '#000000', 0.45));
      ink.lineWidth = 12;
      ink.lineCap = 'round';
      for (const y of [-165, -195, 165]) {
        ink.beginPath();
        ink.moveTo(-150, y + 30 * Math.sign(-y));
        ink.quadraticCurveTo(0, y * 1.25, 150, y + 30 * Math.sign(-y));
        ink.stroke();
      }
    }
    ink.restore();
    ink.fillStyle = css(kind === 'dragon' ? mix(PALETTE.yellow, PALETTE.green, 0.35) : mix(white, PALETTE.yellow, 0.12));
    ink.strokeStyle = css(mix(skin, '#000000', 0.88));
    ink.lineWidth = 16;
    ink.beginPath();
    ink.moveTo(-215, 10);
    ink.quadraticCurveTo(-20, -240, 215, 10);
    ink.quadraticCurveTo(0, 210, -215, 10);
    ink.fill();
    ink.stroke();
  }
  const r = kind === 'cyclops' ? 88 : kind === 'dragon' ? 110 : 190;
  const tint = kind === 'cyclops' ? PALETTE.blue : kind === 'dragon' ? PALETTE.yellow : PALETTE.green;
  const glow = ink.createRadialGradient(0, 0, 8, 0, 0, r);
  glow.addColorStop(0, css(mix(tint, white, 0.55)));
  glow.addColorStop(0.7, css(tint));
  glow.addColorStop(1, css(mix(tint, '#000000', 0.5)));
  ink.fillStyle = glow;
  ink.beginPath();
  ink.arc(0, 0, r, 0, TAU);
  ink.fill();
  ink.strokeStyle = css(mix(tint, '#000000', 0.45));
  ink.lineWidth = 3;
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * TAU;
    ink.beginPath();
    ink.moveTo(Math.cos(a) * r * 0.45, Math.sin(a) * r * 0.45);
    ink.lineTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9);
    ink.stroke();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

function buildCentre(parent) {
  const flat = new THREE.Group();
  flat.rotation.x = -Math.PI / 2;
  flat.position.set(CENTRE_X, 0.008, 2.6);
  parent.add(flat);
  if (legend.id === 'arthur') {
    const outline = new THREE.Shape(
      [
        [0, 1.95],
        [0.13, 1.7],
        [0.15, -0.75],
        [0.62, -0.68],
        [0.62, -0.9],
        [0.1, -0.95],
        [0.1, -1.5],
        [0.2, -1.65],
        [0, -1.85],
        [-0.2, -1.65],
        [-0.1, -1.5],
        [-0.1, -0.95],
        [-0.62, -0.9],
        [-0.62, -0.68],
        [-0.15, -0.75],
        [-0.13, 1.7],
      ].map(p => new THREE.Vector2(...p)),
    );
    legend.sword = new THREE.Group();
    flat.add(legend.sword);
    legend.sword.add(
      new THREE.Mesh(new THREE.ShapeGeometry(outline), new THREE.MeshBasicMaterial({ color: mix(PALETTE.foreground, '#ffffff', 0.7) })),
    );
    const hilt = new THREE.Mesh(
      new THREE.ShapeGeometry(new THREE.Shape(outline.getPoints().filter(p => p.y < -0.6))),
      new THREE.MeshBasicMaterial({ color: PALETTE.yellow }),
    );
    hilt.position.z = 0.003;
    legend.sword.add(hilt);
    const fuller = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 2.1), new THREE.MeshBasicMaterial({ color: PALETTE.blue }));
    fuller.position.set(0, 0.42, 0.003);
    legend.sword.add(fuller);
    return;
  }
  const kind = { norse: 'dragon', greek: 'cyclops', beowulf: 'grendel' }[legend.id];
  const map = eyeTexture(kind);
  const pair = kind === 'grendel';
  const size = pair ? 1.25 : 3.9;
  for (const x of pair ? [-0.85, 0.85] : [0]) {
    const iris = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
    );
    const pupil = new THREE.Mesh(
      new THREE.CircleGeometry(size * (pair ? 0.13 : kind === 'cyclops' ? 0.075 : 0.19), 28),
      new THREE.MeshBasicMaterial({ color: mix(PALETTE.background, '#000000', 0.95) }),
    );
    if (kind === 'dragon') pupil.scale.x = 0.24;
    iris.position.x = x;
    pupil.position.set(x, 0, 0.004);
    flat.add(iris, pupil);
    legend.eyes.push({ iris, pupil, size, home: x, x: 0, y: 0, reach: pair ? 0.2 : kind === 'cyclops' ? 0.05 : 0.09 });
  }
}

function build() {
  materials();
  // Playfield and cabinet.
  const field = add(
    new THREE.PlaneGeometry(11.1, 21.5),
    (fieldMaterial = new THREE.MeshStandardMaterial({ roughness: 0.38 })),
    0.55,
    0,
    0.15,
    scene,
    false,
  );
  field.rotation.x = -Math.PI / 2;
  const frame = new THREE.Shape(
    [
      [-5.9, -11.5],
      [7, -11.5],
      [7, 11.7],
      [-5.9, 11.7],
    ].map(p => new THREE.Vector2(...p)),
  );
  const hole = new THREE.Path();
  hole.moveTo(-5, 10.8);
  hole.lineTo(6.1, 10.8);
  hole.lineTo(6.1, -6);
  for (let i = 1; i <= 48; i++) hole.lineTo(...archPoint((i / 48) * Math.PI));
  hole.closePath();
  frame.holes.push(hole);
  const rim = new THREE.ExtrudeGeometry(frame, { depth: 1.1, bevelEnabled: false });
  rim.rotateX(Math.PI / 2);
  add(rim, surfaces.deck, 0, 1.0, 0);
  add(new THREE.BoxGeometry(12.9, 3, 23.2), surfaces.body, 0.55, -1.6, 0.1);
  for (const x of [-5.95, 7.05]) {
    add(new THREE.BoxGeometry(0.22, 0.34, 23.4), surfaces.chrome, x, 1.05, 0.1);
    add(new THREE.BoxGeometry(0.06, 0.1, 23.4), surfaces.gold, x + Math.sign(x) * 0.13, 0.4, 0.1);
  }
  add(new THREE.BoxGeometry(13.2, 0.4, 0.5), surfaces.chrome, 0.55, 1.0, 11.75);
  for (const x of [-5.2, 6.3])
    for (const z of [-10.5, 10.7]) add(new THREE.CylinderGeometry(0.28, 0.2, 6.2, 12), surfaces.chrome, x, -6, z);
  const archLine = [new THREE.Vector3(6.1, 1.03, 9)];
  for (let i = 0; i <= 48; i++) {
    const [x, z] = archPoint((i / 48) * Math.PI);
    archLine.push(new THREE.Vector3(x, 1.03, z));
  }
  archLine.push(new THREE.Vector3(-5, 1.03, 10));
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(archLine, false, 'centripetal'), 220, 0.05, 8), surfaces.gold);

  // Outer walls.
  seg(-5, 11.5, -5, -6, 0);
  seg(6.1, 9.5, 6.1, -6, 0);
  for (let i = 0; i < 48; i++) seg(...archPoint((i / 48) * Math.PI), ...archPoint(((i + 1) / 48) * Math.PI), 0, { e: 0.1, quiet: true });
  wall(5.1, 11, 5.1, -5, { r: 0.06, h: 0.8, material: surfaces.deck });
  seg(5.1, 8.93, 6.1, 8.93, 0.06, { e: 0.1, quiet: true });
  wall(5.1, -5, 6.1, -6.2, { r: 0.04, h: 0.4, e: 0.2, kind: 'gate' });

  // Rollover lanes at the top, bumpers under them.
  for (const x of [-1.1, 0, 1.1, 2.2]) {
    wall(x, -8.6, x, -7.5, { r: 0.09, h: 0.6, material: surfaces.gold, e: 0.4 });
  }
  for (let i = 0; i < 3; i++) {
    insert('lane' + i, -0.55 + 1.1 * i, -8.05, PALETTE.yellow);
    sensors.push({ id: 'lane', n: i, x: -0.55 + 1.1 * i, z: -8.05, r: 0.42 });
  }
  BUMPERS.forEach(([x, z], i) => {
    const color = [PALETTE.blue, PALETTE.red, mix(PALETTE.foreground, '#ffffff', 0.7)][i];
    const group = new THREE.Group();
    const cap = surfaces.plastic(color);
    const lathe = points =>
      new THREE.LatheGeometry(
        points.map(p => new THREE.Vector2(...p)),
        36,
      );
    add(
      lathe([
        [0, 0],
        [0.68, 0],
        [0.66, 0.1],
        [0.46, 0.16],
        [0.44, 0.62],
        [0, 0.62],
      ]),
      surfaces.flipper,
      0,
      0,
      0,
      group,
    );
    const collar = add(new THREE.TorusGeometry(0.62, 0.05, 10, 36), surfaces.chrome, 0, 0.52, 0, group);
    collar.rotation.x = Math.PI / 2;
    const top = add(
      lathe(
        [
          [0, 0.98],
          [0.2, 0.97],
          [0.5, 0.88],
          [0.68, 0.76],
          [0.7, 0.7],
          [0.4, 0.66],
          [0, 0.66],
        ].reverse(),
      ),
      cap,
      0,
      0,
      0,
      group,
    );
    add(new THREE.TorusGeometry(0.55, 0.1, 12, 40), surfaces.gold, 0, 0.9, 0, group).rotation.x = Math.PI / 2;
    add(new THREE.OctahedronGeometry(0.27), cap, 0, 1.12, 0, group).scale.y = 0.75;
    group.position.set(x, 0, z);
    scene.add(group);
    bumpers.push({ x, z, r: 0.65, cap, top, collar, hit: 0 });
  });

  // Ramps, and the solid block each one shares with its orbit lane.
  const path = [
    [-2.9, 0, -1.5],
    [-2.9, 0.4, -2.8],
    [-2.9, 1.05, -4.4],
    [-2.95, 1.7, -6],
    [-3.2, 1.95, -7.1],
    [-3.88, 2, -7.7],
    [-4.5, 1.95, -7.1],
    [-4.65, 1.8, -5.8],
    [-4.65, 1.5, -2],
    [-4.6, 1.2, 1.2],
    [-4.2, 0.95, 2.8],
    [-3.78, 0.75, 3.9],
    [-3.74, 0.55, 4.9],
  ];
  for (const side of [-1, 1]) {
    const flip = x => (side < 0 ? x : across(x));
    wall(flip(-3.9), -1.5, flip(-3.9), -5.5);
    wall(flip(-3.6), -1.4, flip(-3.6), -4.9);
    wall(flip(-2.2), -1.4, flip(-2.2), -4.2);
    wall(flip(-3.9), -1.5, flip(-3.6), -1.4);
    wall(flip(-3.9), -5.5, flip(-2.2), -4.2);
    // Bumps that push a ball falling out of the orbit away from the outlane.
    wall(flip(-5), -1.45, flip(-4.62), -0.75, { h: 0.5, material: surfaces.gold });
    wall(flip(-4.62), -0.75, flip(-5), -0.3, { h: 0.5, material: surfaces.gold });
    post(flip(-3.75), -1.45);
    post(flip(-2.2), -1.4);
    buildRail(side, path);
    // Lanes and slingshot above the flipper.
    wall(flip(-4.15), 4.2, flip(-4.15), 6.18, { r: 0.07 });
    wall(flip(-4.15), 6.18, flip(-2.35), 7.13, { r: 0.07, h: 0.5, e: 0.15, quiet: true });
    const A = [flip(-3.3), 3.9];
    const B = [flip(-3.3), 5.65];
    const D = [flip(-2.2), 6.2];
    const tint = side < 0 ? PALETTE.green : PALETTE.orange;
    const sling = { side, hit: 0, x: (A[0] + D[0]) / 2, z: (A[1] + D[1]) / 2, cap: surfaces.plastic(tint) };
    seg(...A, ...B, 0.1, { kind: 'rubber' });
    seg(...B, ...D, 0.1, { kind: 'rubber' });
    seg(...A, ...D, 0.1, { kind: 'sling', sling, e: 0.4 });
    const inset = ([x, z], k) => new THREE.Vector2(lerp(x, (A[0] + B[0] + D[0]) / 3, k), lerp(z, (A[1] + B[1] + D[1]) / 3, k));
    const plate = new THREE.ExtrudeGeometry(new THREE.Shape([A, B, D].map(p => inset(p, 0.02))), {
      depth: 0.08,
      bevelEnabled: true,
      bevelSize: 0.05,
      bevelThickness: 0.03,
      bevelSegments: 2,
    });
    plate.rotateX(Math.PI / 2);
    add(plate, sling.cap, 0, 0.72, 0);
    const bolt = new THREE.Shape(
      [
        [0, 0.5],
        [0.07, 0.4],
        [0.07, -0.12],
        [0.2, -0.12],
        [0.2, -0.2],
        [0.05, -0.2],
        [0.05, -0.42],
        [-0.05, -0.42],
        [-0.05, -0.2],
        [-0.2, -0.2],
        [-0.2, -0.12],
        [-0.07, -0.12],
        [-0.07, 0.4],
      ].map(p => new THREE.Vector2(...p)),
    );
    const mark = new THREE.ShapeGeometry(bolt);
    mark.rotateX(Math.PI / 2);
    const markMesh = add(
      mark,
      new THREE.MeshBasicMaterial({ color: mix(PALETTE.background, '#000000', 0.2), side: THREE.DoubleSide }),
      flip(-2.98),
      0.765,
      5.25,
      scene,
      false,
    );
    markMesh.rotation.y = side * -0.4;
    markMesh.scale.setScalar(0.85);
    for (const [a, b] of [
      [A, B],
      [B, D],
      [A, D],
    ]) {
      const band = add(
        new THREE.CylinderGeometry(0.07, 0.07, Math.hypot(b[0] - a[0], b[1] - a[1]), 8),
        surfaces.rubber,
        (a[0] + b[0]) / 2,
        0.32,
        (a[1] + b[1]) / 2,
      );
      band.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(b[0] - a[0], 0, b[1] - a[1]).normalize());
      if (a === A && b === D) {
        sling.band = band;
        sling.home = band.position.clone();
      }
    }
    for (const p of [A, B, D]) post(p[0], p[1], 0.8, PALETTE.foreground);
    slings.push(sling);
    buildFlipper(side);
    sensors.push({ id: 'inlane', n: side, x: flip(-3.74), z: 5.4, r: 0.4 }, { id: 'outlane', n: side, x: flip(-4.6), z: 6.6, r: 0.45 });
    insert(side < 0 ? 'rampL' : 'rampR', flip(-2.9), -0.25, side < 0 ? PALETTE.cyan : PALETTE.orange, 'arrow');
  }
  insert('orbitL', -4.42, -2.05, PALETTE.green, 'arrow');
  insert('orbitR', 4.52, -2.05, PALETTE.green, 'arrow');
  // A gate that stops a plunged ball over the lanes, and lets every other ball by.
  wall(-1.9, -10.0, -1.75, -8.95, { r: 0.05, h: 0.5, e: 0.55, kind: 'stop', material: surfaces.plastic(PALETTE.red) });
  insert('lock', CENTRE_X, -0.85, PALETTE.red, 'arrow');
  sensors.push(
    { id: 'orbit', n: -1, x: -4.45, z: -5, r: 0.5 },
    { id: 'orbit', n: 1, x: 4.55, z: -4.4, r: 0.5 },
    { id: 'spinner', n: 0, x: -4.45, z: -3, r: 0.5 },
  );
  for (let i = 0; i < 5; i++) insert('bonus' + i, CENTRE_X - 1.3 + 0.65 * i, 6.2 - Math.abs(2 - i) * 0.12, PALETTE.yellow, 'dot', 0, 0.85);
  insert('save', CENTRE_X, 8.6, PALETTE.green, 'dot', 0, 1.25);
  insert('kick', -4.62, 4.8, PALETTE.red, 'dot', 0, 0.9);
  insert('double', CENTRE_X, 2.6, PALETTE.yellow, 'dot', 0, 0.01);

  // Targets.
  for (const i of [-1, 0, 1]) buildDrop('core', CENTRE_X + i * 0.64, -1.6, 'z', PALETTE.red);
  for (const i of [0, 1, 2]) {
    buildDrop('volt', 4.92, 0.1 + i * 0.72, 'x', PALETTE.yellow);
    insert('volt' + i, 4.35, 0.1 + i * 0.72, PALETTE.yellow, 'dot', 0, 0.6);
  }
  for (const i of [0, 1]) {
    const z = 0.9 + i * 0.95;
    const mesh = add(new THREE.CylinderGeometry(0.32, 0.32, 0.12, 24), surfaces.plastic(PALETTE.green), -4.9, 0.42, z);
    mesh.rotation.z = Math.PI / 2;
    add(new THREE.TorusGeometry(0.33, 0.05, 8, 24), surfaces.gold, 0, -0.05, 0, mesh).rotation.x = Math.PI / 2;
    add(new THREE.SphereGeometry(0.06, 10, 8), surfaces.gold, 0, -0.1, 0, mesh);
    const s = { mesh, z, hit: 0 };
    standups.push(s);
    seg(-4.88, z - 0.3, -4.88, z + 0.3, 0.06, { kind: 'standup', standup: s, n: i, e: 0.5 });
    insert('stand' + i, -4.3, z, PALETTE.green, 'dot', 0, 0.6);
  }
  for (const x of [-0.98, 1.08]) {
    // the gate's towers stand clear of the ball, on the posts of the bank
    add(new THREE.CylinderGeometry(0.07, 0.09, 1.1, 8), surfaces.dark, x, 0.55, -1.6);
    add(new THREE.ConeGeometry(0.12, 0.35, 8), surfaces.plastic(PALETTE.red), x, 1.25, -1.6);
  }
  // Saucer, spinner, plunger.
  add(
    new THREE.CircleGeometry(0.36, 28),
    new THREE.MeshBasicMaterial({ color: mix(PALETTE.background, '#000000', DARK ? 0.75 : 0.97) }),
    SAUCER.x,
    0.014,
    SAUCER.z,
    scene,
    false,
  ).rotation.x = -Math.PI / 2;
  add(new THREE.TorusGeometry(0.38, 0.045, 10, 36), surfaces.chrome, SAUCER.x, 0.02, SAUCER.z).rotation.x = Math.PI / 2;
  spinner = add(new THREE.BoxGeometry(0.92, 0.62, 0.04), surfaces.plastic(PALETTE.green), -4.45, 0.5, -3);
  spinner.userData.speed = 0;
  spinner.userData.turn = 0;
  add(new THREE.CylinderGeometry(0.03, 0.03, 1.1, 8), surfaces.chrome, -4.45, 0.5, -3).rotation.z = Math.PI / 2;
  plungerMesh = new THREE.Group();
  add(new THREE.CylinderGeometry(0.2, 0.2, 0.16, 20), surfaces.rubber, 0, 0, 0, plungerMesh);
  add(new THREE.CylinderGeometry(0.07, 0.07, 3, 12), surfaces.chrome, 0, -1.5, 0, plungerMesh);
  add(new THREE.SphereGeometry(0.3, 20, 14), surfaces.flipBand, 0, -3.1, 0, plungerMesh);
  plungerMesh.rotation.x = -Math.PI / 2;
  plungerMesh.position.set(LANE_X, 0.3, 8.98);
  scene.add(plungerMesh);
  // Apron over the drain, on both sides of the mouth.
  const apron = new THREE.Shape(
    [
      [-5, 8.9],
      [-1.5, 9.75],
      [1.6, 9.75],
      [5.04, 8.9],
      [5.04, 10.8],
      [-5, 10.8],
    ].map(p => new THREE.Vector2(...p)),
  );
  const plate = new THREE.ExtrudeGeometry(apron, { depth: 0.1, bevelEnabled: false });
  plate.rotateX(Math.PI / 2);
  add(plate, surfaces.deck, 0, 0.95, 0);

  // Locked balls wait in a cradle on the top deck.
  for (const i of [0, 1]) {
    add(new THREE.TorusGeometry(0.4, 0.05, 8, 28), surfaces.plastic(PALETTE.red), -4.9 + i * 0.95, 1.05, -10.7).rotation.x = Math.PI / 2;
    const m = add(new THREE.SphereGeometry(0.36, 28, 20), surfaces.ball, -4.9 + i * 0.95, 1.36, -10.7);
    m.visible = false;
    lockMeshes.push(m);
  }
  buildBackbox();
  const sphere = new THREE.SphereGeometry(BALL_R, 32, 24);
  const haloShape = new THREE.RingGeometry(BALL_R * 1.05, BALL_R * 1.55, 32);
  const haloMaterial = new THREE.MeshBasicMaterial({
    color: DARK ? '#ffffff' : mix(PALETTE.foreground, '#000000', 0.5),
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
  });
  for (let i = 0; i < 6; i++) {
    const m = add(sphere, surfaces.ball);
    m.visible = false;
    ballMeshes.push(m);
    const halo = add(haloShape, haloMaterial, 0, -BALL_R + 0.02, 0, m, false);
    halo.rotation.x = -Math.PI / 2;
  }

  // Sparks: one pool, reused round and round.
  const COUNT = 260;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3).fill(-50), 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
  sparks = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({ size: 0.17, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false }),
  );
  sparks.frustumCulled = false;
  sparks.userData = { next: 0, COUNT, v: new Float32Array(COUNT * 3), life: new Float32Array(COUNT) };
  scene.add(sparks);

  // Everything that never moves becomes a few big meshes.
  for (const flipper of flippers) fuse(flipper.group);
  for (const bumper of bumpers) fuse(bumper.top.parent, new Set([bumper.top, bumper.collar]));
  fuse(plungerMesh);
  fuse(dmd.box, new Set(dmd.box.children.filter(m => m.material.map)));
  const targets = [...drops.core, ...drops.volt].map(t => t.mesh);
  for (const m of [...targets, ...standups.map(s => s.mesh)]) fuse(m);
  fuse(
    scene,
    new Set([
      ...flippers.map(f => f.group),
      ...bumpers.map(b => b.top.parent),
      plungerMesh,
      dmd.box,
      ...targets,
      ...standups.map(s => s.mesh),
      spinner,
      ...slings.map(s => s.band),
      ...beacons,
      ...lockMeshes,
      ...ballMeshes,
      ...Object.values(inserts).map(i => i.mesh),
    ]),
  );

  applyTale(TALES.indexOf(legend));
  scene.fog.near = 45;
  scene.fog.far = 110;
  sun.position.set(-5, 17, 6);
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 14, bottom: -14 });
  buildGlow(0.4, 0.8);
}

function burst(x, y, z, color, count = 14, speed = 6) {
  if (calm()) count = Math.ceil(count / 4);
  const { COUNT, v, life } = sparks.userData;
  const p = sparks.geometry.attributes.position;
  const c = sparks.geometry.attributes.color;
  const tint = mix(color, '#ffffff', 0.25);
  for (let i = 0; i < count; i++) {
    const k = (sparks.userData.next = (sparks.userData.next + 1) % COUNT);
    const a = Math.random() * TAU;
    const s = speed * (0.4 + Math.random() * 0.8);
    p.setXYZ(k, x, y, z);
    c.setXYZ(k, tint.r, tint.g, tint.b);
    v[k * 3] = Math.cos(a) * s;
    v[k * 3 + 1] = 2 + Math.random() * 6;
    v[k * 3 + 2] = Math.sin(a) * s;
    life[k] = 0.35 + Math.random() * 0.4;
  }
  c.needsUpdate = true;
}

function resized() {
  fitPixels();
  // Back off until the cabinet and its backbox are both in the window, centred up and down.
  const corners = [
    [-6.1, 1, 12],
    [7.2, 1, 12],
    [-6.1, 1, -11.5],
    [7.2, 1, -11.5],
  ].map(p => new THREE.Vector3(...p));
  dmd.box.updateMatrixWorld();
  for (const x of [-6.5, 6.5]) corners.push(new THREE.Vector3(x, 5.2, 0).applyMatrix4(dmd.box.matrixWorld));
  const TILT = 0.98;
  const target = view.target.set(0.55, 0, 0);
  const p = new THREE.Vector3();
  let distance = 40;
  for (let i = 0; i < 60; i++) {
    camera.position.set(target.x, distance * Math.sin(TILT), target.z + distance * Math.cos(TILT));
    camera.lookAt(target);
    camera.updateMatrixWorld();
    let low = 9;
    let high = -9;
    let wide = 0;
    for (const corner of corners) {
      p.copy(corner).project(camera);
      low = Math.min(low, p.y);
      high = Math.max(high, p.y);
      wide = Math.max(wide, Math.abs(p.x));
    }
    target.z -= ((low + high) / 2) * distance * 0.3;
    distance *= 1 + (Math.max((high - low) / 2, wide) / 0.965 - 1) * 0.5;
  }
  view.base.copy(camera.position);
}

// ---- Rules ---------------------------------------------------------------------------------------
const after = (seconds, run) => timers.push({ at: time + seconds, run });
function message(big, small = '', seconds = 1.8) {
  game.message = { big, small, until: time + seconds, from: time };
  tell(sentences([big, small], LANG));
}

function award(points) {
  score += points * (game.double > 0 ? 2 : 1);
}

function newBall(x = LANE_X, z = REST_Z) {
  const ball = {
    x,
    z,
    y: 0,
    vx: 0,
    vz: 0,
    vy: 0,
    mode: 'free',
    gated: false,
    inside: new Set(),
    quiet: 0,
    still: 0,
    orbit: 0,
    orbitAt: -9,
  };
  balls.push(ball);
  return ball;
}

function reset() {
  balls = [];
  timers = [];
  score = 0;
  time = 0;
  game = {
    ball: 1,
    locked: 0,
    lockLit: false,
    multiball: false,
    jackpots: new Set(),
    superLit: false,
    jackpotValue: 50000,
    bonus: 0,
    bonusX: 1,
    lanes: [false, false, false],
    stands: [false, false],
    kickback: true,
    double: 0,
    saver: 0,
    saverArmed: true,
    combo: 0,
    comboTimer: 0,
    lastRamp: 0,
    pull: 0,
    pulling: false,
    ratchet: 0,
    auto: 0,
    autoWait: 0,
    skill: Math.floor(random() * 3),
    skillOn: true,
    tilt: 0,
    tilted: false,
    extra: false,
    extraBall: false,
    ending: false,
    pops: 0,
    ramps: 0,
    multiballs: 0,
    saucerSide: 1,
    message: null,
    flash: 0,
    resetting: new Set(),
  };
  for (const target of [...drops.core, ...drops.volt]) {
    target.down = false;
    target.collider.on = true;
  }
  for (const flipper of flippers) {
    flipper.angle = 0.49;
    flipper.omega = 0;
    flipper.up = false;
  }
  newBall();
}

function serve(skill = true) {
  game.tilted = false;
  game.tilt = 0;
  game.ending = false;
  game.saverArmed = true;
  game.skillOn = skill;
  game.skill = Math.floor(random() * 3);
  newBall();
  play('scoop', 0.35, 1.3, 5);
}

function resetBank(name) {
  if (game.resetting.has(name)) return;
  game.resetting.add(name);
  const lift = () => {
    // Never raise a target into a ball.
    if (balls.some(b => drops[name].some(t => Math.hypot(b.x - t.x, b.z - t.z) < 0.7))) return after(0.3, lift);
    for (const t of drops[name]) {
      t.down = false;
      t.collider.on = true;
    }
    game.resetting.delete(name);
    play('reset', 0.65, 1, drops[name][0].x);
  };
  after(0.9, lift);
}

function dropHit(target, ball) {
  if (target.down) return;
  target.down = true;
  target.collider.on = false;
  play('clack', 0.75, 1, target.x);
  burst(target.x, 0.5, target.z, target.name === 'core' ? PALETTE.red : PALETTE.yellow, 10, 4);
  award(1000);
  game.bonus++;
  const set = drops[target.name];
  chime(set.filter(t => t.down).length + 2);
  if (!set.every(t => t.down)) return;
  award(10000);
  game.flash = 0.3;
  if (target.name === 'core') {
    if (game.multiball) resetBank('core');
    else {
      game.lockLit = true;
      message(tale('gate'), say('broken_', { hole: tale('hole') }), 2.4);
      fanfare([2, 4, 5]);
      play('horn', 0.35, 0.75);
    }
  } else {
    game.double = 25;
    message(tale('double'), say('double'), 2.4);
    play('horn', 0.5, legend.horn);
    play('horn', 0.5, legend.horn * 1.5, 0, 0.45);
    resetBank('volt');
  }
}

function rampMade(rail) {
  game.ramps++;
  game.bonus += 2;
  game.combo = game.comboTimer > 0 ? Math.min(game.combo + 1, 9) : 1;
  game.comboTimer = 6;
  game.flash = 0.35;
  if (game.multiball && !game.superLit && !game.jackpots.has(rail.side)) {
    game.jackpots.add(rail.side);
    award(game.jackpotValue);
    message(say('jackpot'), formatScore(game.jackpotValue * (game.double > 0 ? 2 : 1)), 2.2);
    fanfare([4, 5, 7, 8]);
    play('knock', 0.7);
    shake = 0.25;
    if (game.jackpots.size === 2) {
      game.superLit = true;
      after(1.6, () => game.multiball && message(say('superLit'), say('shoot', { hole: tale('hole') }), 2));
      for (const t of drops.core) {
        t.down = true;
        t.collider.on = false;
      }
    }
    return;
  }
  const points = 5000 * game.combo;
  award(points);
  message(game.combo > 1 ? say('combo', { n: game.combo }) : rail.side < 0 ? tale('left') : tale('right'), formatScore(points), 1.4);
  if (rail.side > 0) {
    play('drum', 0.7);
    play('drum', 0.8, 0.9, 0, 0.28);
  }
  fanfare(game.combo > 1 ? [game.combo, game.combo + 1, game.combo + 2] : [3, 5]);
  if (game.ramps === 6 && !game.extraBall) {
    game.extraBall = game.extra = true;
    after(1.4, () => message(tale('extra'), say('extraBall'), 2.4));
    play('knock', 0.9, 1, 0, 0.3);
  }
}

function sensorHit(sensor, ball) {
  const { id, n } = sensor;
  if (id === 'lane') {
    play('tick', 0.45, 1, ball.x);
    award(1000);
    game.bonus++;
    if (game.skillOn && n === game.skill) {
      award(25000);
      message(say('skill'), formatScore(25000), 2);
      fanfare([3, 5, 7]);
      burst(ball.x, 0.4, ball.z, PALETTE.yellow, 24);
    } else chime(n + 1);
    game.skillOn = false;
    game.lanes[n] = true;
    if (game.lanes.every(Boolean)) {
      game.bonusX = Math.min(game.bonusX + 1, 6);
      award(5000);
      message(tale('bonus'), say('bonusX', { x: game.bonusX }));
      fanfare([1, 2, 3, 4]);
      after(0.5, () => game.lanes.fill(false));
    }
  } else if (id === 'orbit') {
    play('tick', 0.35, 1, ball.x);
    if (ball.orbit === -n && time - ball.orbitAt < 3) {
      award(7500);
      game.bonus += 2;
      message(tale('orbit'), formatScore(7500), 1.2);
      fanfare([2, 4, 6], 0.06);
      ball.orbit = 0;
      game.jackpotValue += 5000;
    } else if (ball.gated) {
      ball.orbit = n;
      ball.orbitAt = time;
    }
  } else if (id === 'spinner') {
    spinner.userData.speed = clamp(-ball.vz * 1.6, -48, 48);
    play('steel', 0.25, 0.8, ball.x);
  } else if (id === 'inlane') {
    play('tick', 0.4, 1, ball.x);
    award(500);
  } else if (id === 'outlane') {
    play('tick', 0.4, 0.8, ball.x);
    award(2500);
  }
}

function saucerCaught(ball) {
  ball.mode = 'held';
  ball.vx = ball.vz = 0;
  ball.x = SAUCER.x;
  ball.z = SAUCER.z;
  play('scoop', 0.8);
  shake = Math.max(shake, 0.1);
  const eject = (b, wait) =>
    after(wait, () => {
      if (b.mode !== 'held') return;
      game.saucerSide = -game.saucerSide;
      b.mode = 'free';
      b.vx = game.saucerSide * 9.2;
      b.vz = 5.8 + random() * 0.6;
      b.quiet = 0.3;
      b.noCatch = 0.8;
      play('sling', 0.8, 0.8);
      burst(SAUCER.x, 0.3, SAUCER.z, PALETTE.red, 14);
    });
  if (game.multiball) {
    if (game.superLit) {
      const v = game.jackpotValue * 3;
      award(v);
      play('horn', 0.6);
      play('horn', 0.6, 1.5, 0, 0.3);
      play('horn', 0.6, 2, 0, 0.6);
      burst(SAUCER.x, 0.5, SAUCER.z, PALETTE.orange, 90, 11);
      message(tale('win'), formatScore(v * (game.double > 0 ? 2 : 1)), 2.6);
      fanfare([0, 2, 4, 5, 7, 8]);
      play('knock', 0.9);
      shake = 0.4;
      game.superLit = false;
      game.jackpots.clear();
      game.jackpotValue += 25000;
      resetBank('core');
    } else award(2500);
    return eject(ball, 0.9);
  }
  if (!game.lockLit) {
    award(2500);
    chime(3);
    return eject(ball, 0.8);
  }
  if (game.locked < 2) {
    game.locked++;
    award(10000);
    game.flash = 0.4;
    message(say('locked', { n: game.locked }), say(game.locked === 2 ? 'oneMore' : 'twoMore'), 2.4);
    fanfare(game.locked === 1 ? [0, 4] : [2, 4, 6]);
    after(1.2, () => {
      balls.splice(balls.indexOf(ball), 1);
      serve();
    });
    return;
  }
  // The third ball sets them all free.
  game.multiball = true;
  game.multiballs++;
  log('info', 'multiball', { score });
  game.lockLit = false;
  game.jackpots.clear();
  game.superLit = false;
  game.saver = 16;
  game.saverArmed = false;
  game.locked = 0;
  message(tale('wake'), say('multiball'), 3);
  play('horn', 0.6, 0.5);
  play('drum', 0.9, 0.8);
  burst(SAUCER.x, 0.5, SAUCER.z, PALETTE.red, 50, 9);
  fanfare([0, 2, 4, 5, 7, 8, 7, 8], 0.11);
  game.flash = 1;
  shake = 0.4;
  eject(ball, 1.4);
  for (const wait of [2.0, 2.8])
    after(wait, () => {
      const b = newBall(SAUCER.x, SAUCER.z);
      b.gated = true;
      b.mode = 'held';
      eject(b, 0.05);
    });
  after(3.6, () => resetBank('core'));
}

function drained(ball) {
  balls.splice(balls.indexOf(ball), 1);
  play('drain', 0.65, 1, ball.x);
  if (game.saver > 0 && !game.tilted) {
    game.auto++;
    game.autoWait = Math.max(game.autoWait, 0.7);
    if (!game.multiball) {
      message(tale('saver'), say('saves'));
      game.saver = 0;
    }
    return;
  }
  const left = balls.length + game.auto;
  if (game.multiball && left === 1) {
    game.multiball = false;
    game.superLit = false;
    game.jackpots.clear();
    resetBank('core');
    message(say('multiOver'), '', 1.6);
  }
  if (left > 0 || game.ending) return;
  game.ending = true;
  const bonus = game.tilted ? 0 : game.bonus * 500 * game.bonusX;
  message(
    game.tilted ? say('tilt') : say('bonusIs', { score: formatScore(bonus) }),
    game.tilted ? say('noBonus') : say('hits', { n: game.bonus, x: game.bonusX }),
    2.2,
  );
  if (!game.tilted) fanfare([5, 4, 2, 0], 0.16);
  after(2.1, () => {
    score += bonus;
    game.bonus = 0;
    game.bonusX = 1;
    game.lanes.fill(false);
    game.double = 0;
    game.combo = 0;
    if (game.extra) {
      game.extra = false;
      serve();
      return message(say('shootAgain'), say('extraBall'), 2.2);
    }
    if (game.ball >= 3) {
      play('knock', 0.5);
      return endRound(false, {
        title: tale('over'),
        detail: say('detail', { score: formatScore(score), ramps: game.ramps, multi: game.multiballs }),
      });
    }
    game.ball++;
    game.kickback = true;
    serve();
    message(say('ballN', { n: game.ball }), say(game.ball === 3 ? 'lastOne' : 'luck'), 2);
    log('info', 'ball', { n: game.ball, score });
  });
}

// ---- Physics -------------------------------------------------------------------------------------
function bounce(ball, nx, nz, depth, e, wx = 0, wz = 0) {
  ball.x += nx * depth;
  ball.z += nz * depth;
  const vn = (ball.vx - wx) * nx + (ball.vz - wz) * nz;
  if (vn >= 0) return 0;
  const push = -(1 + (vn < -1.2 ? e / (1 - vn * 0.012) : 0)) * vn; // a hard hit gives back a smaller share
  ball.vx += nx * push;
  ball.vz += nz * push;
  return -vn;
}

function hitCollider(ball, collider, dt) {
  const dx = collider.bx - collider.ax;
  const dz = collider.bz - collider.az;
  const t = clamp(((ball.x - collider.ax) * dx + (ball.z - collider.az) * dz) / (dx * dx + dz * dz), 0, 1);
  let nx = ball.x - collider.ax - dx * t;
  let nz = ball.z - collider.az - dz * t;
  const reach = BALL_R + collider.r;
  const d2 = nx * nx + nz * nz;
  if (d2 >= reach * reach || d2 === 0) return;
  if ((collider.kind === 'gate' && !ball.gated) || (collider.kind === 'stop' && !ball.plunged)) return;
  const d = Math.sqrt(d2);
  nx /= d;
  nz /= d;
  const hit = bounce(ball, nx, nz, reach - d, collider.e);
  if (collider.kind === 'drop') {
    if (hit > 1.5) return dropHit(collider.target, ball);
    if (nz < -0.9) ball.vx += Math.sign(ball.x - CENTRE_X || 1) * 6 * dt; // nothing rests on top of the bank
    return;
  }
  if (hit < 1.2) return;
  if (collider.kind === 'sling' && hit > 2.2 && !game.tilted && t > 0.08 && t < 0.92) {
    ball.vx += nx * 11;
    ball.vz += nz * 11;
    collider.sling.hit = 1;
    play('sling', 0.6, 1, ball.x);
    award(110);
    burst(ball.x - nx * BALL_R, 0.4, ball.z - nz * BALL_R, collider.sling.side < 0 ? PALETTE.green : PALETTE.orange, 8, 4);
    return;
  }
  if (ball.quiet > 0) return;
  ball.quiet = 0.045;
  if (collider.kind === 'standup') {
    play('clack', 0.55, 1.35, ball.x);
    collider.standup.hit = 1;
    award(750);
    game.bonus++;
    if (!game.stands[collider.n]) {
      game.stands[collider.n] = true;
      chime(collider.n + 2);
    }
    if (game.stands.every(Boolean)) {
      game.stands.fill(false);
      award(5000);
      if (!game.kickback) {
        game.kickback = true;
        message(tale('kick'), say('readyLeft'));
        fanfare([1, 3, 5]);
      }
    }
  } else if (!collider.quiet || hit > 6)
    play(collider.kind === 'rubber' || collider.kind === 'sling' ? 'rubber' : 'steel', clamp(hit / 45, 0.04, 0.4), 1, ball.x);
}

function hitFlipper(ball, flipper) {
  const cos = Math.cos(flipper.angle) * -flipper.side;
  const sin = Math.sin(flipper.angle);
  const t = clamp(((ball.x - flipper.x) * cos + (ball.z - flipper.z) * sin) / flipper.length, 0, 1);
  let nx = ball.x - flipper.x - cos * t * flipper.length;
  let nz = ball.z - flipper.z - sin * t * flipper.length;
  const reach = BALL_R + lerp(0.24, 0.14, t);
  const d = Math.hypot(nx, nz);
  if (d >= reach || d === 0) return;
  nx /= d;
  nz /= d;
  const arm = t * flipper.length;
  const hit = bounce(
    ball,
    nx,
    nz,
    reach - d,
    0.32,
    flipper.omega * arm * Math.sin(flipper.angle) * flipper.side,
    flipper.omega * arm * Math.cos(flipper.angle),
  );
  if (hit > 1.5 && ball.quiet <= 0) {
    ball.quiet = 0.05;
    play('rubber', clamp(hit / 40, 0.05, 0.5), 1.2, ball.x);
  }
}

function stepFree(ball, dt) {
  ball.vz += SLOPE * dt * (1 + game.multiballs * 0.03);
  const drag = 1 - 0.09 * dt;
  ball.vx *= drag;
  ball.vz *= drag;
  const speed = Math.hypot(ball.vx, ball.vz);
  if (speed > MAX_SPEED) {
    ball.vx *= MAX_SPEED / speed;
    ball.vz *= MAX_SPEED / speed;
  }
  const before = ball.z;
  ball.x += ball.vx * dt;
  ball.z += ball.vz * dt;
  if (ball.y > 0) {
    ball.vy -= DROP * dt;
    ball.y += ball.vy * dt;
    if (ball.y <= 0) {
      ball.y = 0;
      if (ball.vy < -3) {
        play('rubber', 0.35, 0.8, ball.x);
        ball.vy *= -0.25;
        ball.y = 0.001;
      } else ball.vy = 0;
    }
  }
  if (ball.plunged && ball.gated && ball.z > -7.4) ball.plunged = false;
  if (!ball.gated && ball.z < -7.5) {
    ball.gated = ball.plunged = true;
    if (game.saverArmed) {
      game.saverArmed = false;
      game.saver = Math.max(game.saver, 13);
    }
    play('tick', 0.4, 0.7, 5);
  }
  for (const rail of rails) {
    if (ball.y < 0.15 && ball.vz < 0 && before > rail.z && ball.z <= rail.z && Math.abs(ball.x - rail.x) < 0.52) {
      ball.mode = 'rail';
      ball.rail = rail;
      ball.s = rail.z - ball.z;
      ball.v = -ball.vz;
      ball.off = ball.x - rail.x;
      play('flap', clamp(ball.v / 40, 0.15, 0.5), 1, ball.x);
      return;
    }
  }
  for (const collider of colliders) if (collider.on) hitCollider(ball, collider, dt);
  for (const flipper of flippers) hitFlipper(ball, flipper);
  for (const bumper of bumpers) {
    const dx = ball.x - bumper.x;
    const dz = ball.z - bumper.z;
    const d = Math.hypot(dx, dz) || 0.01;
    if (d >= BALL_R + bumper.r) continue;
    const hit = bounce(ball, dx / d, dz / d, BALL_R + bumper.r - d, 0.5);
    if (game.tilted || hit < 0.4) continue;
    const kick = Math.max(0, 14 - (ball.vx * dx + ball.vz * dz) / d);
    ball.vx += (dx / d) * kick;
    ball.vz += (dz / d) * kick;
    bumper.hit = 1;
    game.pops++;
    game.skillOn = false;
    game.bonus++;
    award(500);
    play('bumper', 0.7, 0.9 + bumpers.indexOf(bumper) * 0.09, bumper.x);
    shake = Math.max(shake, 0.07);
    burst(ball.x - (dx / d) * BALL_R, 0.5, ball.z - (dz / d) * BALL_R, PALETTE.orange, 9, 5);
    if (game.pops % 25 === 0) {
      award(15000);
      message(tale('pops'), formatScore(15000));
      fanfare([4, 6, 8]);
    }
  }
  if (
    Math.hypot(ball.x - SAUCER.x, ball.z - SAUCER.z) < 0.33 &&
    !(ball.noCatch > 0) &&
    !game.tilted &&
    !balls.some(b => b.mode === 'held') &&
    Math.hypot(ball.vx, ball.vz) < (game.lockLit || game.superLit ? 32 : 9)
  )
    return saucerCaught(ball);
  if (game.kickback && !game.tilted && ball.x < -4.2 && ball.z > 7.6 && ball.z < 8.6) {
    game.kickback = false;
    ball.vz = -31;
    ball.vx = 0;
    ball.x = -4.6;
    play('knock', 0.8, 1.2, -5);
    play('spring', 0.5, 1.3, -5);
    play('cry', 0.4, 1, -4);
    message(tale('kick'), say('ballSaved'));
    burst(ball.x, 0.3, ball.z, PALETTE.red, 24);
  }
  for (const s of sensors) {
    const inside = Math.abs(ball.x - s.x) < s.r && Math.abs(ball.z - s.z) < 0.25;
    if (inside && !ball.inside.has(s)) {
      ball.inside.add(s);
      sensorHit(s, ball);
    } else if (!inside) ball.inside.delete(s);
  }
}

function stepRail(ball, dt) {
  const { pts, ds: spacing, length, split } = ball.rail;
  const i = clamp(Math.floor(ball.s / spacing), 0, pts.length - 2);
  const a = pts[i];
  const b = pts[i + 1];
  const tx = (b.x - a.x) / spacing;
  const ty = (b.y - a.y) / spacing;
  const tz = (b.z - a.z) / spacing;
  ball.v += (SLOPE * tz - DROP * ty) * dt;
  ball.v *= 1 - (ball.s > split && ball.v > 9 ? 1.6 : 0.12) * dt;
  ball.s += ball.v * dt;
  if (!ball.made && ball.s > split) {
    ball.made = true;
    rampMade(ball.rail);
  }
  if (ball.s <= 0) {
    Object.assign(ball, { mode: 'free', made: false, y: 0, vy: 0, z: ball.rail.z + 0.01, vx: 0, vz: Math.abs(ball.v) });
    return;
  }
  if (ball.s >= length) {
    const v = Math.min(ball.v, 7);
    Object.assign(ball, { mode: 'free', made: false, x: b.x, z: b.z, y: b.y, vy: 0, vx: tx * v, vz: tz * v });
    play('steel', 0.3, 0.8, ball.x);
    return;
  }
  const t = ball.s / spacing - i;
  ball.off *= 1 - 4 * dt;
  ball.x = lerp(a.x, b.x, t) + ball.off;
  ball.y = lerp(a.y, b.y, t);
  ball.z = lerp(a.z, b.z, t);
}

function collideBalls() {
  for (let i = 0; i < balls.length; i++)
    for (let j = i + 1; j < balls.length; j++) {
      const a = balls[i];
      const b = balls[j];
      if (a.mode === 'held' || b.mode === 'held') continue;
      if (a.mode === 'rail' || b.mode === 'rail') {
        if (a.rail === b.rail && a.mode === b.mode && Math.abs(a.s - b.s) < 2 * BALL_R) {
          const [back, front] = a.s < b.s ? [a, b] : [b, a];
          const gap = 2 * BALL_R - (front.s - back.s);
          back.s -= gap / 2;
          front.s += gap / 2;
          if (back.v > front.v) {
            [back.v, front.v] = [front.v, back.v];
            play('glass', 0.3, 1, a.x);
          }
        }
        continue;
      }
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d >= 2 * BALL_R || d === 0 || Math.abs(a.y - b.y) > 0.5) continue;
      const nx = dx / d;
      const nz = dz / d;
      const push = (2 * BALL_R - d) / 2;
      const vn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
      a.x -= nx * push;
      a.z -= nz * push;
      b.x += nx * push;
      b.z += nz * push;
      if (vn < 0) {
        const k = -vn * 0.95;
        a.vx -= nx * k;
        a.vz -= nz * k;
        b.vx += nx * k;
        b.vz += nz * k;
        if (vn < -1) play('glass', clamp(-vn / 30, 0.1, 0.6), 1, a.x);
      }
    }
}

const inLane = ball => ball.mode === 'free' && !ball.gated && ball.x > 5.1 && ball.z > 8.2 && Math.abs(ball.vz) < 1.5;
function fire(ball, power) {
  ball.vz = -lerp(23, 37, power);
  ball.quiet = 0.1;
  play('spring', 0.4 + power * 0.5, 1, 5.6);
  play('knock', 0.2 + power * 0.3, 1.4, 5.6);
}

// The whole table runs slower for those who want it, and each speed keeps its own best score.
const SPEEDS = [1, 0.8, 0.6];
const bestKey = () => (speed ? `best${speed}` : 'best');
let speed = SPEEDS[saved.get('speed', 0)] ? saved.get('speed', 0) : 0;
function chooseSpeed(n) {
  speed = n % SPEEDS.length;
  saved.set('speed', speed);
  best = saved.get(bestKey(), null);
  $('best').textContent = best === null ? '—' : formatScore(best);
  $('speed').textContent = `${say('speed')}${ZH ? '：' : ': '}${say(`speed${speed}`)}`;
  tell($('speed').textContent);
}

const gameOptions = setting => {
  if (_optionsFrom !== 'paused')
    setting(
      say('speed'),
      SPEEDS.map((_, n) => say(`speed${n}`)),
      speed,
      chooseSpeed,
    );
};

function goOn() {
  _pressed.clear();
  _stepPressed.clear();
  show('playing');
} // the key that resumed is not a move
function restart() {
  if (score > (best ?? 0)) {
    best = score;
    saved.set(bestKey(), best);
    $('best').textContent = formatScore(best);
  } // giving up a round keeps its best
  startRound();
}

// Giving up takes a second press, at least 0.4 s after the first. 5 seconds, or leaving the pause screen, takes the
// question back. A held key or button counts for nothing.
let givingUp = null;
function takeBack() {
  if (!givingUp) return;
  clearTimeout(givingUp.timer);
  givingUp = null;
  fill($('yield'), 'giveUp');
}

function sureToGiveUp() {
  if (!givingUp) {
    givingUp = { at: performance.now(), timer: setTimeout(takeBack, 5000) };
    fill($('yield'), 'giveUpSure');
    urge(spoken('giveUpSure'));
    return false;
  }
  if (performance.now() - givingUp.at < 400) return false;
  takeBack();
  return true;
}

new MutationObserver(() => $('paused').classList.contains('show') || takeBack()).observe($('paused'), { attributeFilter: ['class'] });
$('yield').addEventListener('keydown', e => {
  if (e.repeat) e.preventDefault();
});

function giveUp() {
  if (sureToGiveUp()) restart();
}

function pausedInput(key) {
  if (key === 'g') giveUp();
  else if (ACTIONS.action.includes(key)) goOn();
  else screenInput(key);
}

$('yield').onclick = giveUp;
$('speed').onclick = () => chooseSpeed(speed + 1);
addEventListener('blur', () => {
  if (state === 'playing') show('paused');
}); // the ball waits for whoever looked away

// Flippers, which also move the lit lanes along.
function moveFlippers() {
  for (const flipper of flippers) {
    const name = flipper.side < 0 ? 'left' : 'right';
    const up = isHeld(name) && !game.tilted;
    if (up !== flipper.up) {
      flipper.up = up;
      play(up ? 'flipUp' : 'flipDown', up ? 0.55 : 0.3, 1, flipper.side * 3);
      if (up) {
        if (flipper.side < 0) game.lanes.push(game.lanes.shift());
        else game.lanes.unshift(game.lanes.pop());
      }
    }
  }
}

// The plunger: pulled while the key is held. A ball that was saved goes off by itself.
function pullPlunger(dt) {
  // Plunger.
  const ready = balls.find(inLane);
  if (game.auto > 0 && (game.autoWait -= dt) <= 0 && !balls.some(b => !b.gated && b.x > 5.1)) {
    game.auto--;
    game.autoWait = 0.9;
    game.skillOn = false;
    fire(newBall(), 0.62 + random() * 0.2);
  } else if (ready && (wasPressed('action') || wasPressed('down'))) {
    game.pulling = true;
    game.pull = 0;
    game.ratchet = 0;
  }
  if (game.pulling) {
    if (isHeld('action') || isHeld('down')) {
      game.pull = Math.min(1, game.pull + dt / 1.1);
      game.ratchet += dt;
      if (game.pull < 1 && game.ratchet > 0.07) {
        game.ratchet = 0;
        play('ratchet', 0.3, 0.8 + game.pull * 0.5, 5.6);
      }
    } else {
      game.pulling = false;
      if (ready) fire(ready, game.pull);
      game.pull = 0;
    }
  }
}

// Nudge, with a tilt for overdoing it.
function nudgeTable(dt) {
  game.tilt = Math.max(0, game.tilt - dt * 0.45);
  if (wasPressed('up') && !game.tilted && balls.some(b => b.gated)) {
    game.tilt += 1;
    game.nudge = -(game.nudge ?? 1);
    shake = 0.3;
    play('scoop', 0.5, 0.8);
    for (const b of balls)
      if (b.mode === 'free' && b.gated) {
        b.vx += game.nudge * 2.2;
        b.vz -= 2.6;
      }
    if (game.tilt > 3.2) {
      game.tilted = true;
      game.saver = 0;
      log('info', 'tilt');
      message(tale('tilt'), say('tilt'), 3);
      play('knock', 0.8, 0.6);
    } else if (game.tilt > 2) {
      message(say('danger'), say('easy'), 1.2);
      play('knock', 0.4, 0.8);
    }
  }
}

function swingFlippers(step) {
  for (const flipper of flippers) {
    const goal = flipper.up ? -0.49 : 0.49;
    const direction = Math.sign(goal - flipper.angle);
    flipper.omega = direction
      ? clamp(flipper.omega + direction * (flipper.up ? 1100 : 500) * step, flipper.up ? -18.5 : -11, flipper.up ? 18.5 : 11)
      : 0;
    flipper.angle += flipper.omega * step;
    if ((goal - flipper.angle) * direction <= 0) {
      flipper.angle = goal;
      flipper.omega = 0;
    }
  }
}

// The spinner winds down, clicking at every half turn.
function turnSpinner(dt) {
  const s = spinner.userData;
  const half = Math.floor(s.turn / Math.PI);
  s.turn += s.speed * dt;
  s.speed = damp(s.speed, 0, 0.9, dt);
  if (Math.abs(s.speed) < 1.5) {
    s.speed = 0;
    s.turn = damp(s.turn, Math.round(s.turn / Math.PI) * Math.PI, 8, dt);
  } else if (Math.floor(s.turn / Math.PI) !== half) {
    play('tick', 0.3, 1 + Math.abs(s.speed) / 90, -4.4);
    award(200);
  }
}

function update(dt) {
  if (wasPressed('tale')) {
    screenInput([..._stepPressed].find(key => ACTIONS.tale.includes(key)));
    show('paused');
    return;
  } // another legend: go on with the round, or start over
  if (wasPressed('info')) urge(standing());
  dt *= SPEEDS[speed];
  time += dt;
  for (const timer of timers.filter(t => t.at <= time)) {
    timers.splice(timers.indexOf(timer), 1);
    timer.run();
    if (state !== 'playing') return;
  }

  moveFlippers();
  pullPlunger(dt);
  nudgeTable(dt);
  if (balls.some(b => b.gated)) game.saver = Math.max(0, game.saver - dt);
  game.double = Math.max(0, game.double - dt);
  game.comboTimer = Math.max(0, game.comboTimer - dt);
  game.flash = Math.max(0, game.flash - dt);

  const step = dt / SUBSTEPS;
  for (let n = 0; n < SUBSTEPS; n++) {
    swingFlippers(step);
    for (const ball of [...balls]) {
      ball.quiet -= step;
      ball.noCatch -= step;
      if (ball.mode === 'free') stepFree(ball, step);
      else if (ball.mode === 'rail') stepRail(ball, step);
    }
    collideBalls();
  }
  turnSpinner(dt);

  for (const ball of [...balls]) {
    if (ball.z > 9.7 && ball.x < 5.1) {
      drained(ball);
      continue;
    }
    // A ball that has come to rest where no flipper can reach it gets a tap.
    const cradled = ball.z > 5.5 && flippers.some(f => f.up);
    ball.still = ball.mode === 'free' && ball.gated && !cradled && Math.hypot(ball.vx, ball.vz) < 0.6 ? ball.still + dt : 0;
    if (ball.still > 1.5) {
      ball.still = 0;
      ball.vx += (random() - 0.5) * 10;
      ball.vz -= 5;
      play('scoop', 0.4);
    }
  }
}

// ---- Drawing -------------------------------------------------------------------------------------
function lampTo(id, on, dt) {
  const i = inserts[id];
  i.level = damp(i.level, on ? 1 : 0, 22, dt);
  i.mesh.material.color.copy(i.off).lerp(i.on, i.level);
}

let clock = 0;
function drawBalls() {
  ballMeshes.forEach((m, i) => {
    const b = balls[i];
    m.visible = !!b;
    if (b) m.position.set(b.x, b.y + BALL_R - (b.mode === 'held' ? 0.13 : 0), b.z);
  });
  ballMeshes.forEach(m => {
    m.material = game.multiball ? surfaces.ringBall : surfaces.ball;
  });
  lockMeshes.forEach((m, i) => {
    m.visible = i < game.locked;
  });
}

// The centrepiece follows the ball, and burns brighter when roused.
function watchBall(dt) {
  const watched = balls.find(b => b.gated);
  for (const eye of legend.eyes) {
    eye.x = damp(eye.x, watched ? clamp((watched.x - CENTRE_X) / 5, -1, 1) : Math.sin(clock * 0.7) * 0.7, 6, dt);
    eye.y = damp(eye.y, watched ? clamp((2.6 - watched.z) / 9, -1, 1) : 0, 6, dt);
    eye.pupil.position.x = eye.home + eye.x * eye.size * eye.reach;
    eye.pupil.position.y = eye.y * eye.size * eye.reach * 0.6;
    eye.iris.material.color.setScalar(0.62 + 0.05 * Math.sin(clock * 5) + (game.multiball ? 0.3 : 0) + (game.flash > 0 ? 0.35 : 0));
  }
  if (legend.sword) {
    const aim = watched ? Math.atan2(-(watched.x - CENTRE_X), 2.6 - watched.z) : Math.sin(clock * 0.5) * 0.6;
    const turn = Math.atan2(Math.sin(aim - legend.sword.rotation.z), Math.cos(aim - legend.sword.rotation.z));
    legend.sword.rotation.z += turn * (1 - Math.exp(-5 * dt));
  }
}

// Whatever has been struck springs back.
function bounceParts(dt, attract, still, blink) {
  for (const bumper of bumpers) {
    bumper.hit = damp(bumper.hit, 0, 9, dt);
    bumper.collar.position.y = 0.52 - bumper.hit * 0.3;
    bumper.top.scale.setScalar(1 + bumper.hit * 0.1);
    bumper.cap.emissiveIntensity =
      0.3 +
      bumper.hit * 1.5 +
      (attract && !still ? 0.35 * Math.max(0, Math.sin(clock * 3 + bumper.x * 2)) : 0) +
      (game.flash > 0 && blink ? 0.6 : 0);
  }
  for (const s of slings) {
    s.hit = damp(s.hit, 0, 12, dt);
    s.cap.emissiveIntensity = 0.2 + s.hit * 1.3;
    s.band.position.set(s.home.x - s.side * s.hit * 0.18, 0.32, s.home.z - s.hit * 0.08);
  }
  for (const s of standups) {
    s.hit = damp(s.hit, 0, 10, dt);
    s.mesh.position.x = -4.9 - s.hit * 0.08;
    s.mesh.material.emissiveIntensity = 0.25 + s.hit * 1.4;
  }
  for (const t of [...drops.core, ...drops.volt]) {
    t.y = damp(t.y, t.down ? -0.42 : 0.4, 26, dt);
    t.mesh.position.y = t.y;
  }
}

// Sparks fall, dust rises.
function drawSparks(dt, still) {
  const { COUNT, v, life } = sparks.userData;
  const p = sparks.geometry.attributes.position;
  for (let i = 0; i < COUNT; i++)
    if (life[i] > 0) {
      life[i] -= dt;
      v[i * 3 + 1] -= 22 * dt;
      if (life[i] <= 0) p.setXYZ(i, 0, -50, 0);
      else p.setXYZ(i, p.getX(i) + v[i * 3] * dt, Math.max(0.05, p.getY(i) + v[i * 3 + 1] * dt), p.getZ(i) + v[i * 3 + 2] * dt);
    }
  p.needsUpdate = true;
  const dp = legend.dust.geometry.attributes.position;
  if (!still)
    for (let i = 0; i < dp.count; i++) {
      const y = dp.getY(i) + dt * (dp.getX(i) > 0 ? 1.3 : 0.25);
      dp.setY(i, y > 6 ? -8 : y);
    }
  dp.needsUpdate = true;
}

// Every lamp in the playfield says what it is worth to shoot there.
function lightLamps(dt, attract, still, blink, slow) {
  let k = 0;
  const lamp = (id, on) => lampTo(id, attract ? still || Math.sin(clock * 5 - k++ * 0.55) > 0.2 : on || (game.flash > 0 && blink), dt);
  for (let i = 0; i < 3; i++) {
    lamp('lane' + i, game.skillOn ? i === game.skill && blink : game.lanes[i]);
    lamp('volt' + i, drops.volt[i].down || (game.double > 0 && blink));
  }
  const jackpot = side => game.multiball && !game.superLit && !game.jackpots.has(side);
  lamp('rampL', game.multiball ? jackpot(-1) && blink : game.comboTimer > 0 ? blink : slow);
  lamp('rampR', game.multiball ? jackpot(1) && blink : game.comboTimer > 0 ? blink : slow);
  lamp(
    'orbitL',
    balls.some(b => b.orbit && time - b.orbitAt < 3),
  );
  lamp('orbitR', slow && game.multiball);
  lamp('lock', (game.lockLit || game.superLit) && blink);
  for (let i = 0; i < 5; i++) lamp('bonus' + i, game.bonusX > i + 1);
  lamp('save', game.saver > 3 || (game.saver > 0 && blink) || (game.saverArmed && slow));
  lamp('kick', game.kickback);
  lamp('stand0', game.stands[0]);
  lamp('stand1', game.stands[1]);
}

// Rolling, on wood and on wire.
function hearRolling() {
  if (bank) {
    let roll = 0;
    let wire = 0;
    if (state === 'playing' && !_muted)
      for (const b of balls) {
        if (b.mode === 'rail') wire = Math.max(wire, Math.min(1, Math.abs(b.v) / 18) * (b.s > b.rail.split ? 1 : 0.35));
        else if (b.mode === 'free' && b.y <= 0.01) roll = Math.max(roll, Math.min(1, Math.hypot(b.vx, b.vz) / 28));
      }
    rollGain.gain.setTargetAtTime(roll * 0.13, _audio.currentTime, 0.03);
    wireGain.gain.setTargetAtTime(wire * 0.16, _audio.currentTime, 0.03);
  }
}

// The camera leans a little toward the ball.
function leanCamera(dt, still) {
  const lead = balls.find(b => b.gated) ?? null;
  view.x = damp(view.x, state === 'playing' && lead && !still ? clamp(lead.x, -5, 5) * 0.09 : 0, 2.5, dt);
  view.z = damp(view.z, state === 'playing' && lead && !still ? clamp(lead.z, -9, 9) * 0.03 : 0, 2.5, dt);
  camera.position.set(view.base.x + view.x, view.base.y, view.base.z + view.z);
  camera.lookAt(view.target.x + view.x * 0.35, 0, view.target.z + view.z);
}

function draw(dt) {
  const moving = state !== 'paused' && state !== 'help';
  if (moving) clock += dt;
  music(
    { norse: 98, arthur: 130.8, greek: 146.8, beowulf: 110 }[legend.id],
    legend.id === 'arthur' ? [0, 2, 4, 5, 7, 9, 10] : legend.id === 'greek' ? [0, 1, 4, 5, 7, 8, 10] : [0, 2, 3, 5, 7, 9, 10],
    !!game?.multiball && state === 'playing',
    state === 'playing' || state === 'title',
  );
  const still = calm();
  const blink = still || clock % 0.5 < 0.25;
  const slow = still || clock % 0.8 < 0.45;
  const attract = state !== 'playing' && state !== 'paused';

  drawBalls();
  watchBall(dt);
  beacons.forEach((flame, i) => {
    const on = drops.volt[i].down || game.double > 0 || attract;
    flame.scale.setScalar(Math.max(0.001, damp(flame.scale.x, on ? 1 + 0.16 * Math.sin(clock * 17 + i * 2) : 0, 12, dt)));
  });
  for (const flipper of flippers) flipper.group.rotation.y = flipper.side < 0 ? -flipper.angle : Math.PI + flipper.angle;
  spinner.rotation.x = spinner.userData.turn;
  plungerMesh.position.z = 8.98 + game.pull * 0.95;

  if (moving) {
    bounceParts(dt, attract, still, blink);
    drawSparks(dt, still);
  }

  lightLamps(dt, attract, still, blink, slow);

  drawDisplay(attract);
  drawPanel();

  hearRolling();

  leanCamera(dt, still);
}

function drawDisplay(attract) {
  if ((dmd.next -= 1) > 0) return;
  dmd.next = 3;
  const { c: ink } = dmd;
  const amber = css(mix(mix(PALETTE.orange, PALETTE.yellow, 0.5), '#ffffff', DARK ? 0.1 : 0.4));
  const dim = css(mix('#000000', mix(PALETTE.orange, '#ffffff', 0.15), 0.72));
  ink.setTransform(FINE, 0, 0, FINE, 0, 0);
  ink.fillStyle = css(mix('#000000', PALETTE.orange, 0.018));
  ink.fillRect(0, 0, 160, 40);
  ink.textAlign = 'center';
  ink.textBaseline = 'middle';
  const face = `ui-monospace, ${ZH ? `${HAN}, ` : ''}monospace`;
  // Chinese: never under 13 dots high (before FINE), and the two lines a little further apart to make room.
  const text = (string, y, size, color) => {
    if (ZH) {
      if (size >= 10 && size < 14) size = 14;
      y = y > 28 ? 32 : y === 9 ? 10 : y === 15 ? 13 : y;
    }
    ink.font = `900 ${size}px ${face}`;
    const wide = ink.measureText(string).width;
    if (wide > 170) ink.font = `900 ${Math.max(9, (size * 170) / wide)}px ${face}`;
    ink.fillStyle = color;
    ink.fillText(string, 80, y, 154);
  };
  const note = game.message;
  if (attract) {
    const page = Math.floor(clock / 2.5) % 3;
    if (state === 'over') {
      text(formatScore(score), 16, 24, amber);
      text(say('gameOver'), 34, 10, dim);
    } else if (page === 0) {
      text(say('press'), 21, 20, calm() || clock % 0.8 < 0.5 ? amber : dim);
    } else if (page === 1) {
      text(say('bestScore'), 9, 11, dim);
      text(best === null ? '0' : formatScore(best), 27, 21, amber);
    } else {
      text(tale('name'), 12, 16, amber);
      text(say('lock3'), 30, 14, dim);
    }
  } else if (note && time < note.until) {
    const pop = Math.min(1, (time - note.from) * 7);
    text(note.big, note.small ? 15 : 21, Math.max(2, 23 * pop), amber);
    if (note.small) text(note.small, 33, 11, dim);
    if (time - note.from < 0.3 && !calm()) {
      ink.fillStyle = amber;
      for (let i = 0; i < 8; i++) ink.fillRect((i * 21 + Math.floor(time * 90)) % 160, i % 2 ? 0 : 39, 12, 1);
    }
  } else {
    text(formatScore(score), 16, 26, amber);
    text(
      game.pulling || balls.some(inLane)
        ? say('hold')
        : game.multiball
          ? game.superLit
            ? say('shoot', { hole: tale('hole') })
            : say('ramps')
          : say('status', { n: game.ball, x: game.bonusX }),
      34,
      10,
      dim,
    );
    if (game.pulling) {
      ink.fillStyle = amber;
      ink.fillRect(0, 38, 160 * game.pull, 2);
    }
  }
  dmd.texture.needsUpdate = true;
}

let panelText = '';
const aimNow = () =>
  game.multiball
    ? game.superLit
      ? say('goalWin', { hole: tale('holeLong'), win: tale('winGoal') })
      : say('goalRamps')
    : game.lockLit
      ? say(game.locked === 2 ? 'goalMulti' : 'goalLock', { hole: tale('holeLong') })
      : say('goalBreak', { gate: tale('gate') });
const standing = () =>
  sentences(
    [
      say('points', { score: formatScore(score) }),
      `${say('rowBall')}${ZH ? '' : ' '}${say('ofThree', { n: game.ball })}`,
      `${say('rowLocked')} ${game.locked}`,
      aimNow(),
    ],
    LANG,
  );
function drawPanel() {
  const down = drops.core.filter(t => t.down).length;
  const volts = drops.volt.filter(t => t.down).length;
  const goal = aimNow();
  const rows = [
    [say('rowBall'), `${say('ofThree', { n: game.ball })}${game.extra ? ' +1' : ''}`],
    [tale('gate'), game.lockLit ? say('lockLit') : `${down} / 3`],
    [say('rowLocked'), game.multiball ? say('rowMulti') : `${game.locked} / 2`],
    [tale('double'), game.double > 0 ? say('x2for', { n: Math.ceil(game.double) }) : `${volts} / 3`],
    [say('rowBonus'), `x${game.bonusX}`],
    [say('rowJackpot'), formatScore(game.jackpotValue)],
  ];
  const html = `<p class="key">${goal}</p><table>${rows.map(([a, b]) => `<tr><td class="dim">${a}</td><td>${b}</td></tr>`).join('')}</table>`;
  if (html !== panelText) $('panel').innerHTML = panelText = html;
  $('panel').hidden = state !== 'playing' && state !== 'paused';
}

chooseSpeed(speed);
