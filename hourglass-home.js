(() => {
  const canvas = document.querySelector('.hourglass-sand');
  const context = canvas.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const stems = [[2, 16], [84, 98]];
  const palette = ['#dcb974', '#f3d9a1', '#a97d42', '#efc77d', '#c99d5a'];
  let grains = [];
  let frame = 0;
  let previous = 0;
  let settlingTime = 0;
  const settleAfter = 2.4;
  let shakeX = 0;
  let shakeY = 0;

  function reset() {
    cancelAnimationFrame(frame);
    previous = 0;
    settlingTime = 0;
    frame = 0;
    shakeX = shakeY = 0;
    grains = Array.from({ length: 680 }, (_, index) => {
      const [left, right] = stems[index % 2];
      return {
        left, right, x: left + Math.random() * (right - left),
        y: 2 + Math.random() * 72, vx: (Math.random() - .5) * 11,
        vy: 15 + Math.random() * 28, size: .62 + Math.random() * .58,
        color: palette[index % palette.length]
      };
    });
    if (reduce.matches) {
      for (let step = 0; step < 180; step++) advance(1 / 60);
      paint();
    } else {
      frame = requestAnimationFrame(tick);
    }
  }

  function advance(dt) {
    const floors = new Float32Array(100).fill(168);
    grains.sort((a, b) => b.y - a.y);
    for (const grain of grains) {
      grain.vx = (grain.vx + shakeX * dt) * .96;
      grain.vy = Math.max(-85, Math.min(290, grain.vy + (210 + shakeY) * dt));
      grain.x += grain.vx * dt;
      if (grain.x < grain.left || grain.x > grain.right) {
        grain.x = Math.max(grain.left, Math.min(grain.right, grain.x));
        grain.vx *= -.55;
      }
      const column = Math.round(grain.x);
      const floor = Math.max(2, floors[column] - grain.size);
      grain.y += grain.vy * dt;
      if (grain.y < 2) { grain.y = 2; grain.vy = Math.abs(grain.vy) * .32; }
      if (grain.y >= floor) {
        grain.y = floor;
        grain.vy = Math.abs(grain.vy) > 30 ? -grain.vy * .18 : 0;
        if (Math.abs(shakeX) + Math.abs(shakeY) > 50) grain.vy -= Math.random() * 9;
        floors[column] = floor - grain.size * .72;
      }
    }
    shakeX *= Math.exp(-dt * 4);
    shakeY *= Math.exp(-dt * 4);
  }

  function paint() {
    context.clearRect(0, 0, canvas.width, canvas.height);
    for (const grain of grains) {
      if (grain.y < 0) continue;
      context.fillStyle = grain.color;
      context.fillRect(grain.x, grain.y, grain.size, grain.size);
    }
  }

  function tick(now) {
    const dt = previous ? Math.min((now - previous) / 1000, .032) : 1 / 60;
    previous = now;
    advance(dt);
    paint();
    settlingTime += dt;
    if (settlingTime < settleAfter) {
      frame = requestAnimationFrame(tick);
    } else {
      frame = 0;
      previous = 0;
    }
  }

  let gravity;
  let lastImpulse = -Infinity;
  function motion(event) {
    if (reduce.matches) return;
    const raw = event.acceleration;
    const g = event.accelerationIncludingGravity;
    const hasGravity = Number.isFinite(g?.x) && Number.isFinite(g?.y);
    const delta = hasGravity && gravity ? { x: g.x - gravity.x, y: g.y - gravity.y } : { x: 0, y: 0 };
    if (hasGravity) gravity = { x: g.x, y: g.y };
    const x = Number.isFinite(raw?.x) && Math.abs(raw.x) > Math.abs(delta.x) ? raw.x : delta.x;
    const y = Number.isFinite(raw?.y) && Math.abs(raw.y) > Math.abs(delta.y) ? raw.y : delta.y;
    const power = Math.hypot(x, y, Number.isFinite(raw?.z) ? raw.z * .65 : 0);
    if (power < .65) return;
    const now = performance.now();
    if (now - lastImpulse < 75) return;
    lastImpulse = now;
    settlingTime = 0;
    shakeX = Math.max(-300, Math.min(300, shakeX + x * 42));
    shakeY = Math.max(-430, shakeY - power * 37);
    if (!frame) frame = requestAnimationFrame(tick);
    const bounce = Math.min(78, power * 19);
    for (const grain of grains) {
      grain.vy -= bounce * (.4 + Math.random() * .6);
      grain.vx += Math.max(-35, Math.min(35, x * 8)) + (Math.random() - .5) * bounce;
    }
  }

  if (matchMedia('(pointer: coarse)').matches && typeof window.DeviceMotionEvent === 'function') {
    if (typeof DeviceMotionEvent.requestPermission === 'function') {
      document.addEventListener('click', async () => {
        try {
          if (await DeviceMotionEvent.requestPermission() === 'granted') {
            window.addEventListener('devicemotion', motion);
          }
        } catch { /* The sand still falls normally. */ }
      }, { once: true, capture: true });
    } else {
      window.addEventListener('devicemotion', motion);
    }
  }

  addEventListener('pageshow', event => { if (event.persisted) reset(); });
  reduce.addEventListener('change', reset);
  reset();
})();
