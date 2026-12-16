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
  let jostle = 0;

  function reset() {
    cancelAnimationFrame(frame);
    previous = 0;
    settlingTime = 0;
    frame = 0;
    shakeX = shakeY = jostle = 0;
    grains = Array.from({ length: 680 }, (_, index) => {
      const [left, right] = stems[index % 2];
      const homeX = left + Math.random() * (right - left);
      return {
        left, right, x: homeX, homeX, phase: Math.random() * Math.PI * 2,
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
      grain.vx = Math.max(-32, Math.min(32, (grain.vx + (shakeX + (grain.homeX - grain.x) * 145) * dt) * .91));
      grain.vy = Math.min(290, grain.vy + (210 + shakeY) * dt);
      grain.x += grain.vx * dt;
      if (grain.x < grain.left || grain.x > grain.right) {
        grain.x = Math.max(grain.left, Math.min(grain.right, grain.x));
        grain.vx *= -.55;
      }
      const column = Math.round(grain.homeX);
      const floor = Math.max(2, floors[column] - grain.size);
      grain.y += grain.vy * dt;
      if (grain.y < 2) { grain.y = 2; grain.vy = Math.abs(grain.vy) * .32; }
      if (grain.y >= floor) {
        grain.y = floor;
        grain.vy = Math.abs(grain.vy) > 30 ? -grain.vy * .18 : 0;
        floors[column] = floor - grain.size * .72;
      }
    }
    shakeX *= Math.exp(-dt * 4);
    shakeY *= Math.exp(-dt * 4);
    jostle *= Math.exp(-dt * 7);
  }

  function paint() {
    context.clearRect(0, 0, canvas.width, canvas.height);
    for (const grain of grains) {
      if (grain.y < 0) continue;
      context.fillStyle = grain.color;
      const lift = jostle * (1 + Math.sin(previous * .045 + grain.phase)) / 2;
      context.fillRect(grain.x, Math.max(2, grain.y - lift), grain.size, grain.size);
    }
  }

  function tick(now) {
    const dt = previous ? Math.min((now - previous) / 1000, .032) : 1 / 60;
    previous = now;
    advance(dt);
    paint();
    settlingTime += dt;
    if (settlingTime < (reduce.matches ? 1 : settleAfter)) {
      frame = requestAnimationFrame(tick);
    } else {
      frame = 0;
      previous = 0;
    }
  }

  let gravity;
  let previousTilt;
  let lastMotion = -Infinity;
  let lastImpulse = -Infinity;
  let sensorSeen = false;
  function shake(x, y, z) {
    const power = Math.hypot(x, y, z * .8);
    if (power < .28) return;
    const now = performance.now();
    if (now - lastImpulse < 60) return;
    lastImpulse = now;
    settlingTime = 0;
    const strength = reduce.matches ? .65 : 1;
    shakeX = Math.max(-300, Math.min(300, shakeX + x * 34 * strength));
    shakeY = Math.max(-65, Math.min(65, -y * 18 * strength));
    jostle = Math.min(10, (3 + power * 2) * strength);
    if (!frame) frame = requestAnimationFrame(tick);
    for (const grain of grains) {
      grain.vx += Math.max(-24, Math.min(24, x * 7));
    }
  }

  function motion(event) {
    const raw = event.acceleration;
    const current = event.accelerationIncludingGravity;
    const axes = ['x', 'y', 'z'];
    if (!axes.some(axis => Number.isFinite(raw?.[axis]) || Number.isFinite(current?.[axis]))) return;
    sensorSeen = true;
    const acceleration = axes.map(axis => {
      const delta = Number.isFinite(current?.[axis]) && Number.isFinite(gravity?.[axis])
        ? current[axis] - gravity[axis] : 0;
      const direct = raw?.[axis];
      return Number.isFinite(direct) && Math.abs(direct) > Math.abs(delta) ? direct : delta;
    });
    gravity = current;
    if (Math.hypot(...acceleration) > .28) lastMotion = performance.now();
    shake(...acceleration);
  }

  function orientation({ beta, gamma }) {
    if (!Number.isFinite(beta) || !Number.isFinite(gamma)) return;
    sensorSeen = true;
    const previous = previousTilt;
    previousTilt = { beta, gamma };
    if (!previous || performance.now() - lastMotion < 200) return;
    const delta = (next, old) => ((next - old + 540) % 360) - 180;
    shake(delta(gamma, previous.gamma) * .32, delta(beta, previous.beta) * .32, 0);
  }

  window.addEventListener('devicemotion', motion);
  window.addEventListener('deviceorientation', orientation);
  const permissionAPI = typeof window.DeviceMotionEvent?.requestPermission === 'function'
    ? window.DeviceMotionEvent : window.DeviceOrientationEvent;
  if (typeof permissionAPI?.requestPermission === 'function') {
    const hourglassLink = canvas.closest('a');
    let permissionRequested = false;
    document.addEventListener('click', event => {
      if (permissionRequested || sensorSeen || !event.isTrusted ||
          !(navigator.maxTouchPoints > 0 || event.pointerType === 'touch')) return;
      const link = event.target.closest('a');
      if (link && link !== hourglassLink) return;
      if (link === hourglassLink) event.preventDefault();
      permissionRequested = true;
      // Safari requires the permission request to run inside the tap.
      permissionAPI.requestPermission().catch(() => { permissionRequested = false; });
    }, { capture: true });
  }

  addEventListener('pageshow', event => { if (event.persisted) reset(); });
  reduce.addEventListener('change', reset);
  reset();
})();
