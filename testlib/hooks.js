window.T = {
  renderer,
  scene,
  show,
  calm,
  camera,
  comfort,
  sun,
  sinceEnd,
  rolled,
  name: NAME,
  words: WORDS[LANG],
  end: () =>
    endRound(false, {
      title: tale('over'),
      detail: say('detail', { score: formatScore(score), ramps: game.ramps, multi: game.multiballs }),
    }),
  mine: () => true,
  get busy() {
    return 0;
  },
  get state() {
    return state;
  },
  get g() {
    return game;
  },
  get score() {
    return score;
  },
  get balls() {
    return balls;
  },
  flippers,
  STEP,
  seed(n) {
    _seed = n;
  },
  start: () => startRound(),
  tick(n, before) {
    for (let i = 0; i < n && state === 'playing'; i++) {
      before?.();
      _inStep = true;
      update(STEP);
      _inStep = false;
      _stepPressed.clear();
    }
  },
  hold(key, on) {
    if (on) _held.set(key, key);
    else _held.delete(key);
  },
  press(key) {
    _stepPressed.add(key);
  },
};
