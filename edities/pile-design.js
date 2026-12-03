(() => {
  const stage = document.querySelector('canvas');
  const ctx = stage.getContext('2d');
  const source = new Image();
  const pieces = [];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const stamp = document.createElement('canvas');
  stamp.width = stamp.height = 64;
  const brush = stamp.getContext('2d');
  const radius = stamp.width / 2;
  const mask = brush.createRadialGradient(radius, radius, 0, radius, radius, radius);
  mask.addColorStop(0, '#fff');
  mask.addColorStop(.55, '#fffc');
  mask.addColorStop(1, '#fff0');
  let width, height, dpr, selected, drag;
  let tool = 'move';

  function layout() {
    const rect = stage.getBoundingClientRect();
    const oldW = width, oldH = height;
    width = rect.width;
    height = rect.height;
    dpr = Math.min(2, devicePixelRatio || 1);
    stage.width = Math.round(width * dpr);
    stage.height = Math.round(height * dpr);
    if (oldW && oldH) {
      for (const piece of pieces) {
        piece.x *= width / oldW;
        piece.y *= height / oldH;
        piece.homeX *= width / oldW;
        piece.homeY *= height / oldH;
      }
    }
  }
  new ResizeObserver(layout).observe(stage);
  layout();

  function createPiece(index) {
    const ink = document.createElement('canvas');
    ink.width = 300;
    ink.height = 170;
    const pixels = ink.getContext('2d', { willReadFrequently: true });
    const inkHeight = 195 * source.naturalHeight / source.naturalWidth;
    pixels.drawImage(source, (ink.width - 195) / 2, (ink.height - inkHeight) / 2, 195, inkHeight);
    const spread = Math.min(width * .29, height * .37, 220);
    const angle = index * 2.4;
    const distance = Math.sqrt(index / 12) * spread * (.66 + Math.random() * .28);
    return {
      ink, pixels, inkHeight, x: width / 2 + Math.cos(angle) * distance,
      y: height / 2 + Math.sin(angle) * distance * .67,
      scale: Math.max(.24, Math.min(.69, width / 670, height / 480)) * (.67 + Math.random() * .55),
      phase: Math.random() * Math.PI * 2, loose: true, group: index
    };
  }

  function box(piece) {
    return { x: piece.x - piece.ink.width * piece.scale / 2, y: piece.y - piece.ink.height * piece.scale / 2 };
  }
  function handle(piece) {
    return { x: piece.x + 98 * piece.scale + 5, y: piece.y + piece.inkHeight / 2 * piece.scale + 5 };
  }
  function coords(event) {
    const rect = stage.getBoundingClientRect();
    return { x: event.clientX - rect.x, y: event.clientY - rect.y };
  }
  function local(piece, point) {
    const origin = box(piece);
    return { x: (point.x - origin.x) / piece.scale, y: (point.y - origin.y) / piece.scale };
  }
  function hit(point) {
    return [...pieces].reverse().find(piece => {
      const p = local(piece, point);
      return p.x >= 0 && p.y >= 0 && p.x < piece.ink.width && p.y < piece.ink.height &&
        piece.pixels.getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data[3] > 28;
    });
  }

  function draw(now) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    for (const piece of pieces) {
      if (piece.loose && !reduce.matches) {
        const elapsed = now / 1000;
        piece.x = Math.max(50, Math.min(width - 50, piece.homeX + Math.sin(elapsed * (2 + piece.phase / 5) + piece.phase) * Math.min(68, width * .12) + Math.sin(elapsed * 19 + piece.phase) * 2.5));
        piece.y = Math.max(22, Math.min(height - 22, piece.homeY + Math.cos(elapsed * 4 + piece.phase) * 9));
      }
      const origin = box(piece);
      ctx.drawImage(piece.ink, origin.x, origin.y, piece.ink.width * piece.scale, piece.ink.height * piece.scale);
    }
    if (selected && tool === 'move') {
      const grip = handle(selected);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1;
      ctx.strokeRect(selected.x - 101 * selected.scale, selected.y - selected.inkHeight / 2 * selected.scale - 4, 202 * selected.scale, selected.inkHeight * selected.scale + 8);
      ctx.fillStyle = '#fff';
      ctx.fillRect(grip.x - 5, grip.y - 5, 10, 10);
    }
    requestAnimationFrame(draw);
  }

  function snap(piece) {
    let candidate;
    let gap = 18;
    for (const other of pieces) {
      if (other.group === piece.group) continue;
      const rx = 81 * (piece.scale + other.scale);
      const ry = (piece.inkHeight * piece.scale + other.inkHeight * other.scale) * .43;
      const dx = piece.x - other.x, dy = piece.y - other.y;
      const direction = Math.atan2(dy / ry, dx / rx);
      const deltaX = other.x + Math.cos(direction) * rx - piece.x;
      const deltaY = other.y + Math.sin(direction) * ry - piece.y;
      const distance = Math.hypot(deltaX, deltaY);
      if (distance < gap) {
        gap = distance;
        candidate = { other, deltaX, deltaY };
      }
    }
    if (!candidate) return;
    const group = piece.group;
    candidate.other.loose = false;
    for (const member of pieces) {
      if (member.group !== group) continue;
      member.x += candidate.deltaX;
      member.y += candidate.deltaY;
      member.group = candidate.other.group;
    }
  }

  function smear(piece, from, to) {
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 8));
    let previous = from;
    for (let index = 1; index <= steps; index++) {
      const x = from.x + (to.x - from.x) * index / steps;
      const y = from.y + (to.y - from.y) * index / steps;
      brush.clearRect(0, 0, stamp.width, stamp.height);
      brush.drawImage(piece.ink, radius - previous.x, radius - previous.y);
      brush.globalCompositeOperation = 'destination-in';
      brush.fillStyle = mask;
      brush.fillRect(0, 0, stamp.width, stamp.height);
      brush.globalCompositeOperation = 'source-over';
      piece.pixels.globalAlpha = .68;
      piece.pixels.drawImage(stamp, x - radius, y - radius);
      piece.pixels.globalAlpha = 1;
      previous = { x, y };
    }
  }

  stage.addEventListener('pointerdown', event => {
    if (drag || event.button !== 0) return;
    const at = coords(event);
    const grip = selected && tool === 'move' ? handle(selected) : null;
    const resizing = grip && Math.hypot(grip.x - at.x, grip.y - at.y) < 15;
    const piece = resizing ? selected : hit(at);
    selected = piece;
    if (!piece) return;
    piece.loose = false;
    stage.setPointerCapture(event.pointerId);
    drag = {
      id: event.pointerId, piece, at, resizing,
      last: local(piece, at), scale: piece.scale,
      members: resizing || tool === 'smudge' ? [] : pieces.filter(p => p.group === piece.group).map(p => ({ p, x: p.x, y: p.y }))
    };
  });
  stage.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const at = coords(event);
    const { piece } = drag;
    if (tool === 'smudge') {
      const p = local(piece, at);
      smear(piece, drag.last, p);
      drag.last = p;
    } else if (drag.resizing) {
      const distance = Math.hypot(at.x - piece.x, at.y - piece.y);
      const start = Math.hypot(drag.at.x - piece.x, drag.at.y - piece.y);
      piece.scale = Math.max(.13, Math.min(1.7, drag.scale * distance / start));
    } else {
      for (const { p, x, y } of drag.members) {
        p.x = x + at.x - drag.at.x;
        p.y = y + at.y - drag.at.y;
      }
    }
  });
  stage.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    const at = coords(event);
    if (tool === 'move' && (drag.resizing || Math.hypot(at.x - drag.at.x, at.y - drag.at.y) > 3)) snap(drag.piece);
    drag = null;
  });
  stage.addEventListener('pointercancel', () => { drag = null; });
  for (const button of document.querySelectorAll('button[data-tool]')) {
    button.addEventListener('click', () => {
      if (drag) return;
      tool = stage.dataset.tool = button.dataset.tool;
      for (const control of document.querySelectorAll('button[data-tool]')) {
        control.setAttribute('aria-pressed', String(control === button));
      }
    });
  }

  source.src = '../images/design-pile.webp';
  source.decode().then(() => {
    for (let index = 0; index < 12; index++) {
      const piece = createPiece(index);
      piece.homeX = piece.x;
      piece.homeY = piece.y;
      pieces.push(piece);
    }
    requestAnimationFrame(draw);
  });
})();
