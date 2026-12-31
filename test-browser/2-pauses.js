async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  for (let i = 0; i < 100 && !window.T; i++) await wait(100);
  const out = {};
  const $ = id => document.getElementById(id);
  const key = (k, c = k) => {
    for (const type of ['keydown', 'keyup'])
      window.dispatchEvent(new KeyboardEvent(type, { key: k, code: c, bubbles: true, cancelable: true }));
  };
  const is = async s => {
    for (let i = 0; i < 1000 && T.state !== s; i++) await wait(30);
    return T.state === s;
  };
  const frames = async n => {
    for (; n; n--) await new Promise(requestAnimationFrame);
    await wait(100);
  };
  await frames(20);
  const kept = $('best').textContent;
  key('s', 'KeyS');
  await frames(3);
  out.ownBest = $('best').textContent === '—' && kept !== '—';
  key('s', 'KeyS');
  await frames(3);
  key('s', 'KeyS');
  await frames(3);
  out.backAgain = $('best').textContent === kept;
  key(' ', 'Space');
  out.starts = await is('playing');
  key('2', 'Digit2');
  out.legendPauses = await is('paused');
  out.legend = document.querySelector('#paused .on').dataset.tale === '1';
  key(' ', 'Space');
  out.goesOn = await is('playing');
  await frames(3);
  out.noPull = !T.g.pulling;
  window.dispatchEvent(new Event('blur'));
  out.blurPauses = await is('paused');
  T.g.ball = 3;
  const before = $('yield').textContent;
  key('g', 'KeyG');
  key('g', 'KeyG');
  await wait(450);
  await frames(3);
  out.asks = T.state === 'paused' && $('yield').textContent !== before && T.g.ball === 3;
  key('g', 'KeyG');
  out.newGame = (await is('playing')) && T.g.ball === 1;
  key('Escape');
  await is('paused');
  key('1', 'Digit1');
  await frames(3);
  out.staysPaused = T.state === 'paused';
  key('Escape');
  out.escGoesOn = await is('playing');
  return JSON.stringify({ ok: Object.values(out).every(Boolean), out });
};
