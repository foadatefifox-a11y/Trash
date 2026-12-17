(() => {
  watchTrashClock(({ period }) => {
    document.documentElement.dataset.findsPeriod = period;
  });

  for (const link of document.querySelectorAll('.letter-link')) {
    const label = link.querySelector('.letter-label');
    function followPointer(event) {
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
      const bounds = link.getBoundingClientRect();
      const half = label.offsetWidth / 2;
      const x = Math.max(half + 4, Math.min(innerWidth - half - 4, event.clientX + 8));
      const gap = link.dataset.edition === '03' ? 42 : 33;
      const halfHeight = label.offsetHeight / 2;
      const below = event.clientY + gap + halfHeight;
      const y = below + halfHeight + 4 <= innerHeight
        ? below
        : event.clientY - gap - halfHeight;
      label.style.setProperty('--label-x', (x - bounds.left) + 'px');
      label.style.setProperty('--label-y', (y - bounds.top) + 'px');
    }
    link.addEventListener('pointerenter', followPointer);
    link.addEventListener('pointermove', followPointer);
    link.addEventListener('pointerleave', () => {
      label.style.removeProperty('--label-x');
      label.style.removeProperty('--label-y');
    });
  }

  const sCanvas = document.querySelector('.rectangle-s');
  const sContext = sCanvas.getContext('2d');
  if (sContext) {
    const phone = matchMedia('(max-width: 650px) and (orientation: portrait)');
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const shapes = [
      {
        "path": "M6.9480 90.7930 C6.9480 137.9160 40.6800 166.1940 95.2570 185.5450 L95.2570 185.5450 C140.3810 202.9160 158.2760 220.7710 158.2760 252.0180 L158.2760 252.0180 C158.2760 285.7700 132.4620 309.0790 88.3080 309.0790 L88.3080 309.0790 C58.5350 309.0790 30.2570 299.1620 10.9070 287.2450 L10.9070 287.2450 L0.0000 323.4610 C17.8550 335.3780 53.0820 344.8110 85.3190 344.8110 L85.3190 344.8110 C164.2140 344.8110 202.4300 300.1520 202.4300 248.5640 L202.4300 248.5640 C202.4300 199.4410 173.6270 172.1530 117.0710 150.3180 L117.0710 150.3180 C70.9370 132.4630 50.6180 117.0710 50.6180 85.8240 L50.6180 85.8240 C50.6180 63.0000 67.9490 35.7110 113.5970 35.7110 L113.5970 35.7110 C143.8550 35.7110 166.1940 45.6290 177.1010 51.5870 L177.1010 51.5870 L189.0180 16.3610 C174.1520 7.9380 149.3080 0.0000 115.0910 0.0000 L115.0910 0.0000 C50.0920 0.0000 6.9480 38.7010 6.9480 90.7930 Z",
        "width": 202.43,
        "height": 344.811
      },
      {
        "path": "M5.2880 69.0920 C5.2880 104.9520 30.9570 126.4720 72.4900 141.1970 C106.8280 154.4160 120.4470 168.0040 120.4470 191.7830 C120.4470 217.4680 100.8030 235.2070 67.2020 235.2070 C44.5450 235.2070 23.0260 227.6590 8.3000 218.5900 L0.0000 246.1510 C13.5880 255.2190 40.3950 262.3970 64.9270 262.3970 C124.9660 262.3970 154.0480 228.4130 154.0480 189.1550 C154.0480 151.7720 132.1290 131.0060 89.0900 114.3910 C53.9830 100.8020 38.5190 89.0900 38.5190 65.3110 C38.5190 47.9420 51.7080 27.1750 86.4460 27.1750 C109.4730 27.1750 126.4730 34.7230 134.7720 39.2570 L143.8420 12.4490 C132.5290 6.0400 113.6230 0.0000 87.5840 0.0000 C38.1200 0.0000 5.2880 29.4500 5.2880 69.0920 Z",
        "width": 154.048,
        "height": 262.397
      }
    ];
    const palette = ['#fa562d', '#ffca28', '#56d8e6', '#8573ff', '#f34eac', '#8ee758'];
    const columns = 5;
    const rows = 9;
    const randomSize = () => .22 + Math.random() * .75;
    const blocks = Array.from({ length: columns * rows }, (_, index) => ({
      color: palette[(index + Math.floor(index / columns)) % palette.length],
      fromWidth: randomSize(), fromHeight: randomSize(),
      toWidth: randomSize(), toHeight: randomSize(),
      start: null, duration: 650 + Math.random() * 1100
    }));
    let frame = 0;
    let shape;
    let outline;

    function drawRectangles(now) {
      frame = 0;
      const { width, height } = shape;
      const cellWidth = width / columns;
      const cellHeight = height / rows;
      sContext.clearRect(0, 0, sCanvas.width, sCanvas.height);
      sContext.save();
      sContext.scale(sCanvas.width / width, sCanvas.height / height);
      sContext.clip(outline);
      sContext.fillStyle = '#17131c';
      sContext.fillRect(0, 0, width, height);
      blocks.forEach((block, index) => {
        block.start ??= now;
        let progress = Math.min(1, (now - block.start) / block.duration);
        if (progress === 1) {
          block.fromWidth = block.toWidth;
          block.fromHeight = block.toHeight;
          block.toWidth = randomSize();
          block.toHeight = randomSize();
          block.start = now;
          progress = 0;
        }
        const blend = progress * progress * (3 - 2 * progress);
        const blockWidth = cellWidth * (block.fromWidth + (block.toWidth - block.fromWidth) * blend);
        const blockHeight = cellHeight * (block.fromHeight + (block.toHeight - block.fromHeight) * blend);
        sContext.fillStyle = block.color;
        sContext.fillRect(
          (index % columns + .5) * cellWidth - blockWidth / 2,
          (Math.floor(index / columns) + .5) * cellHeight - blockHeight / 2,
          blockWidth, blockHeight
        );
      });
      sContext.restore();
      if (!reduceMotion.matches) frame = requestAnimationFrame(drawRectangles);
    }

    function updateRectangles() {
      cancelAnimationFrame(frame);
      shape = shapes[Number(phone.matches)];
      outline = new Path2D(shape.path);
      sCanvas.width = Math.ceil(shape.width * 2);
      sCanvas.height = Math.ceil(shape.height * 2);
      drawRectangles(performance.now());
    }
    phone.addEventListener('change', updateRectangles);
    reduceMotion.addEventListener('change', updateRectangles);
    updateRectangles();
  }

  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const currentA = document.querySelector('.yellow-a');
  const nextA = document.querySelector('.yellow-a-next');
  const sequence = [0, 1, 2, 3, 4, 5, 6, 7, 8, 7, 6, 5, 4, 3, 2, 1];
  const framePosition = index => '0 ' + index * 12.5 + '%';
  let frame = 0;
  currentA.style.backgroundPosition = framePosition(sequence[0]);

  function advanceA() {
    frame = (frame + 1) % sequence.length;
    nextA.style.backgroundPosition = framePosition(sequence[frame]);
    const wipe = nextA.animate(
      [{ clipPath: 'inset(0 0 100%)' }, { clipPath: 'inset(0)' }],
      { duration: 420, easing: 'ease-in-out' }
    );
    wipe.onfinish = () => {
      currentA.style.backgroundPosition = nextA.style.backgroundPosition;
      setTimeout(advanceA, 110);
    };
  }
  setTimeout(advanceA, 240);

  const track = document.querySelector('.t-track');
  const entries = [[-14, 5.5], [114, 5.5], [50, 111], [50, -12]];
  const junction = [50, 5.5];
  for (let index = 0; index < 4; index++) {
    const bug = new Image();
    bug.className = 't-roach';
    bug.src = 'edities/cockroach.webp';
    bug.alt = '';
    track.append(bug);
    let entry = index;

    function run() {
      const exit = (entry + 1 + Math.floor(Math.random() * 3)) % entries.length;
      const points = [entries[entry], junction, entries[exit]];
      const widths = points.slice(1).map(([x, y], i) =>
        Math.hypot((x - points[i][0]) * .7404, y - points[i][1])
      );
      const length = widths[0] + widths[1];
      const offset = widths[0] / length;
      const angle = (from, to) => Math.atan2(to[1] - from[1], (to[0] - from[0]) * .7404) * 180 / Math.PI + 90;
      const inAngle = angle(points[0], junction);
      const rawOut = angle(junction, points[2]);
      const outAngle = rawOut - 360 * Math.round((rawOut - inAngle) / 360);
      const key = ([x, y], heading, time) => ({
        left: x + '%', top: y + '%', opacity: 1, offset: time,
        transform: `translate(-50%, -50%) rotate(${heading}deg)`
      });
      const crossing = bug.animate([
        key(points[0], inAngle, 0), key(junction, inAngle, offset - .018),
        key(junction, outAngle, offset + .018), key(points[2], outAngle, 1)
      ], { duration: length * (13 + Math.random() * 8), easing: 'linear' });
      crossing.onfinish = () => {
        const choices = [0, 1, 2, 3].filter(side => side !== exit && side !== entry);
        entry = choices[Math.floor(Math.random() * choices.length)];
        setTimeout(run, 130 + Math.random() * 340);
      };
    }
    bug.decode().then(() => setTimeout(run, index * 290), () => {});
  }
})();
