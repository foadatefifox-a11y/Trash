(() => {
  const stage = document.querySelector('canvas');
  const ctx = stage.getContext('2d');
  const source = new Image();
  const pieces = [];
  const dog = document.querySelector('.dog-start');
  let width, height, dpr, selected, drag;
  let ctrlHeld = false;
  window.addEventListener('keydown', event => { ctrlHeld = event.ctrlKey; });
  window.addEventListener('keyup', event => { ctrlHeld = event.ctrlKey; });
  window.addEventListener('blur', () => { ctrlHeld = false; });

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
      }
    }
  }
  new ResizeObserver(layout).observe(stage);
  layout();

  function createPiece(dogBounds) {
    const ink = document.createElement('canvas');
    ink.width = 300;
    ink.height = 170;
    const pixels = ink.getContext('2d', { willReadFrequently: true });
    const inkHeight = 195 * source.naturalHeight / source.naturalWidth;
    pixels.drawImage(source, (ink.width - 195) / 2, (ink.height - inkHeight) / 2, 195, inkHeight);
    const scale = Math.min(.68, width / 1000, height / 610) * (.66 + Math.random() * .34);
    const marginX = 104 * scale;
    const marginY = inkHeight * scale / 2 + 5;
    const maxX = Math.max(marginX, width - marginX);
    const maxY = Math.max(marginY, height - marginY);
    const clearOfDog = (x, y) => x + marginX < dogBounds.left || x - marginX > dogBounds.right ||
      y + marginY < dogBounds.top || y - marginY > dogBounds.bottom;
    let best;
    let clearance = -Infinity;
    for (let attempt = 0; attempt < 24; attempt++) {
      const x = marginX + Math.random() * (maxX - marginX);
      const y = marginY + Math.random() * (maxY - marginY);
      if (!clearOfDog(x, y)) continue;
      const gap = Math.min(...pieces.map(other => Math.hypot(x - other.x, y - other.y)));
      if (gap > clearance) {
        best = { x, y };
        clearance = gap;
      }
    }
    best ??= [{ x: maxX, y: maxY }, { x: maxX, y: marginY },
      { x: marginX, y: maxY }, { x: marginX, y: marginY }].find(({ x, y }) => clearOfDog(x, y));
    if (!best) return null;
    return {
      ink, pixels, inkWidth: 195, inkHeight, ...best, scale,
      anchors: [{ x: 0, y: 0, width: 195, height: inkHeight }]
    };
  }

  function box(piece) {
    return { x: piece.x + ((piece.offsetX ?? 0) - piece.ink.width / 2) * piece.scale, y: piece.y + ((piece.offsetY ?? 0) - piece.ink.height / 2) * piece.scale };
  }
  function handles(piece, sides) {
    const x = piece.inkWidth * piece.scale / 2;
    const y = piece.inkHeight * piece.scale / 2;
    const grips = [
      { mode: 'size', x: x + 5, y: y + 5 },
      { mode: 'rotate', x: 0, y: -y - 24 }
    ];
    if (sides) grips.push(
      { mode: 'x', x: -x - 8, y: 0 }, { mode: 'x', x: x + 8, y: 0 },
      { mode: 'y', x: 0, y: -y - 6 }, { mode: 'y', x: 0, y: y + 8 }
    );
    return grips.map(grip => ({ ...grip, x: piece.x + grip.x, y: piece.y + grip.y }));
  }

  function bakeTransform(piece, { angle, sx, sy }) {
    if (!angle && sx === 1 && sy === 1) return;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const transform = (x, y) => ({
      x: x * sx * cos - y * sy * sin,
      y: x * sx * sin + y * sy * cos
    });
    const originX = (piece.offsetX ?? 0) - piece.ink.width / 2;
    const originY = (piece.offsetY ?? 0) - piece.ink.height / 2;
    const bounds = [originX, originX + piece.ink.width].flatMap(x =>
      [originY, originY + piece.ink.height].map(y => transform(x, y)));
    const left = Math.floor(Math.min(...bounds.map(point => point.x)));
    const top = Math.floor(Math.min(...bounds.map(point => point.y)));
    const ink = document.createElement('canvas');
    const inkWidth = Math.ceil(Math.max(...bounds.map(point => point.x))) - left;
    const inkHeight = Math.ceil(Math.max(...bounds.map(point => point.y))) - top;
    // Keep repeated stretches and rotations within a usable raster size.
    const density = Math.min(1, 4096 / Math.max(inkWidth, inkHeight));
    ink.width = Math.ceil(inkWidth * density);
    ink.height = Math.ceil(inkHeight * density);
    const pixels = ink.getContext('2d', { willReadFrequently: true });
    pixels.setTransform(density, 0, 0, density, -left * density, -top * density);
    pixels.rotate(angle);
    pixels.scale(sx, sy);
    pixels.drawImage(piece.ink, originX, originY);
    pixels.resetTransform();
    const anchors = piece.anchors.map(anchor => {
      const center = transform(anchor.x, anchor.y);
      return {
        x: center.x * density,
        y: center.y * density,
        width: (Math.abs(cos) * sx * anchor.width + Math.abs(sin) * sy * anchor.height) * density,
        height: (Math.abs(sin) * sx * anchor.width + Math.abs(cos) * sy * anchor.height) * density
      };
    });
    Object.assign(piece, {
      ink, pixels, anchors, scale: piece.scale / density,
      offsetX: left * density + ink.width / 2,
      offsetY: top * density + ink.height / 2,
      inkWidth: 2 * Math.max(...anchors.map(anchor => Math.abs(anchor.x) + anchor.width / 2)),
      inkHeight: 2 * Math.max(...anchors.map(anchor => Math.abs(anchor.y) + anchor.height / 2))
    });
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

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    for (const piece of pieces) {
      const origin = box(piece);
      const transform = drag?.piece === piece && drag.transform;
      ctx.save();
      if (transform) {
        ctx.translate(piece.x, piece.y);
        ctx.rotate(transform.angle);
        ctx.scale(transform.sx, transform.sy);
        ctx.translate(-piece.x, -piece.y);
      }
      ctx.drawImage(piece.ink, origin.x, origin.y, piece.ink.width * piece.scale, piece.ink.height * piece.scale);
      ctx.restore();
    }
    if (selected && !drag?.transform) {
      ctx.fillStyle = '#fff';
      ctx.font = '22px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const { mode, x, y } of handles(selected, ctrlHeld)) {
        if (mode === 'rotate') ctx.fillText('↻', x, y);
        else if (mode === 'x') ctx.fillRect(x - 3, y - 6, 6, 12);
        else if (mode === 'y') ctx.fillRect(x - 6, y - 3, 12, 6);
        else ctx.fillRect(x - 5, y - 5, 10, 10);
      }
    }
    requestAnimationFrame(draw);
  }

  stage.addEventListener('pointerdown', event => {
    if (drag || event.button !== 0) return;
    const at = coords(event);
    const grips = selected ? handles(selected, event.ctrlKey) : [];
    const grip = grips.find(({ x, y }) => Math.hypot(x - at.x, y - at.y) < 12);
    const piece = grip ? selected : hit(at);
    selected = piece;
    if (!piece) return;
    stage.setPointerCapture(event.pointerId);
    const mode = grip?.mode;
    drag = {
      id: event.pointerId, piece, at, mode,
      transform: mode && mode !== 'size' ? { angle: 0, sx: 1, sy: 1 } : null,
      scale: piece.scale,
      x: piece.x, y: piece.y
    };
  });
  stage.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const at = coords(event);
    if (!drag.mode && !drag.moved && Math.hypot(at.x - drag.at.x, at.y - drag.at.y) <= 5) return;
    drag.moved = true;
    const { piece } = drag;
    if (drag.transform) {
      if (drag.mode === 'rotate') {
        const startX = drag.at.x - piece.x;
        const startY = drag.at.y - piece.y;
        drag.transform.angle = Math.hypot(startX, startY) < 10
          ? (at.x - drag.at.x) * .025
          : Math.atan2(at.y - piece.y, at.x - piece.x) - Math.atan2(startY, startX);
      } else {
        const axis = drag.mode;
        const factor = (at[axis] - piece[axis]) / (drag.at[axis] - piece[axis]);
        drag.transform[axis === 'x' ? 'sx' : 'sy'] = Math.max(.18, Math.min(3, factor));
      }
    } else if (drag.mode === 'size') {
      const distance = Math.hypot(at.x - piece.x, at.y - piece.y);
      const start = Math.hypot(drag.at.x - piece.x, drag.at.y - piece.y);
      piece.scale = Math.max(.13, Math.min(1.7, drag.scale * distance / start));
    } else {
      piece.x = Math.max(0, Math.min(width, drag.x + at.x - drag.at.x));
      piece.y = Math.max(0, Math.min(height, drag.y + at.y - drag.at.y));
    }
  });
  stage.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    if (drag.transform) bakeTransform(drag.piece, drag.transform);
    drag = null;
  });
  stage.addEventListener('pointercancel', () => { drag = null; });
  source.src = '../images/design-pile.webp';
  source.decode().then(() => {
    dog.disabled = false;
    requestAnimationFrame(draw);
  }).catch(() => { dog.setAttribute('aria-label', 'The piece image could not load'); });

  const portrait = dog.querySelector('img');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let wiggle;
  dog.addEventListener('click', () => {
    const rect = portrait.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    const startX = rect.left + rect.width * .91;
    const startY = rect.top + rect.height * .57;
    const origin = { x: startX - stageRect.left, y: startY - stageRect.top };
    const dogRect = dog.getBoundingClientRect();
    const piece = createPiece({
      left: dogRect.left - stageRect.left, right: dogRect.right - stageRect.left,
      top: dogRect.top - stageRect.top, bottom: dogRect.bottom - stageRect.top
    });
    if (!piece) return;
    if (reducedMotion.matches) {
      pieces.push(piece);
      return;
    }
    wiggle?.cancel();
    wiggle = portrait.animate([
      { transform: 'rotate(0deg)' },
      { transform: 'rotate(10deg)', offset: .37 },
      { transform: 'rotate(0deg)' }
    ], { duration: 420, easing: 'ease-in-out' });

    const drop = document.createElement('img');
    drop.className = 'dog-drop';
    drop.src = source.src;
    drop.alt = '';
    const dropWidth = piece.inkWidth * piece.scale;
    Object.assign(drop.style, { left: startX + 'px', top: startY + 'px', width: dropWidth + 'px' });
    document.body.append(drop);
    const dx = piece.x - origin.x;
    const dy = piece.y - origin.y;
    const flight = drop.animate([
      { transform: 'translate(-50%, -50%) scale(.25)', opacity: 0 },
      { opacity: 1, offset: .23 },
      { transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px)` }
    ], { duration: 420, easing: 'ease-in', fill: 'forwards' });
    const land = () => {
      drop.remove();
      pieces.push(piece);
    };
    flight.finished.then(land, land);
  });
})();
