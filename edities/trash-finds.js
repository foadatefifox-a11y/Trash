(() => {
  const field = document.querySelector('.hunt-field');
  const character = document.querySelector('.character');
  const hint = document.querySelector('#hint');
  const clock = document.querySelector('#find-clock');
  const result = document.querySelector('.result');
  const resultImage = document.querySelector('.result-image');
  const defaultHint = 'WASD or arrow keys to walk. E to collect.';
  const pixelsPerMeter = 80;
  const pickupDistance = .55 * pixelsPerMeter;
  const speed = 2.2 * pixelsPerMeter;
  const edge = 32;
  const pools = {
    day: [{ id: 'banana', name: 'Old Banana', type: 'waste', speciality: '+5 health', rarity: 'rare', image: '../images/finds-banana-natural.webp' }],
    night: [{ id: 'bottle', name: 'Jupiler Bottle', type: 'glass', speciality: '−30 sanity', rarity: 'uncommon', image: '../images/finds-bottle.webp' }]
  };
  const spawns = {};
  const player = { x: field.clientWidth / 2, y: field.clientHeight / 2 };
  const pressed = new Set();
  const directions = {
    arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1],
    a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1]
  };
  const collected = new Set();
  const storageKey = 'trashy-finds-collected';
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (Array.isArray(saved)) for (const id of saved) collected.add(id);
  } catch { /* In this case only the current visit keeps the collection. */ }

  let period;
  let nearby;
  let frame = 0;
  let lastTime = 0;

  function bounds() {
    return {
      left: Math.min(edge, field.clientWidth / 2),
      right: Math.max(field.clientWidth - edge, field.clientWidth / 2),
      top: Math.min(edge, field.clientHeight / 2),
      bottom: Math.max(field.clientHeight - edge, field.clientHeight / 2)
    };
  }

  function place(node, point) {
    node.style.left = point.x + 'px';
    node.style.top = point.y + 'px';
  }

  function fit(point, area = bounds()) {
    point.x = Math.max(area.left, Math.min(area.right, point.x));
    point.y = Math.max(area.top, Math.min(area.bottom, point.y));
    return point;
  }

  function distance(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function spawnPool(phase) {
    const area = bounds();
    const pool = pools[phase];
    const objects = [];
    let nearest;
    const bearing = Math.random() * Math.PI * 2;
    for (let i = 0; i < 32; i++) {
      const angle = bearing + i * Math.PI / 16;
      const point = fit({ x: player.x + pixelsPerMeter * Math.cos(angle), y: player.y + pixelsPerMeter * Math.sin(angle) }, area);
      if (!nearest || distance(point, player) > distance(nearest, player)) nearest = point;
      if (distance(point, player) >= pixelsPerMeter - .001) break;
    }

    function add(point) {
      const item = pool[Math.floor(Math.random() * pool.length)];
      const node = document.createElement('span');
      node.className = 'find';
      const image = document.createElement('img');
      image.src = item.image;
      image.alt = '';
      node.append(image);
      place(node, point);
      objects.push({ ...point, node, item, collected: false });
    }

    add(nearest);
    for (let attempt = 0; attempt < 75 && objects.length < 4; attempt++) {
      const point = {
        x: area.left + Math.random() * (area.right - area.left),
        y: area.top + Math.random() * (area.bottom - area.top)
      };
      if (distance(point, player) <= pixelsPerMeter * 1.15 || objects.some(other => distance(other, point) < 70)) continue;
      add(point);
    }
    return objects;
  }

  function updateNearby() {
    nearby = null;
    let closest = pickupDistance;
    for (const object of spawns[period] ?? []) {
      if (object.collected) continue;
      const gap = distance(player, object);
      if (gap <= closest) {
        nearby = object;
        closest = gap;
      }
    }
    for (const object of spawns[period] ?? []) object.node.dataset.reachable = String(object === nearby);
    const message = nearby ? 'Press E to collect ' + nearby.item.name + '.' : defaultHint;
    if (hint.textContent !== message) hint.textContent = message;
  }

  function switchPeriod(next) {
    if (period === next) return;
    for (const object of spawns[period] ?? []) object.node.remove();
    period = next;
    document.documentElement.dataset.period = period;
    spawns[period] ??= spawnPool(period);
    for (const object of spawns[period]) if (!object.collected) field.append(object.node);
    updateNearby();
  }

  function showFind(object) {
    object.collected = true;
    object.node.remove();
    const item = object.item;
    collected.add(item.id);
    try {
      localStorage.setItem(storageKey, JSON.stringify([...collected]));
    } catch { /* In this case only the current visit keeps the collection. */ }
    stopMovement();
    updateNearby();
    document.querySelector('#find-name').textContent = item.name;
    document.querySelector('#find-type').textContent = item.type;
    document.querySelector('#find-speciality').textContent = item.speciality;
    const rarity = document.querySelector('#find-rarity');
    rarity.textContent = item.rarity;
    rarity.dataset.rarity = item.rarity;
    document.querySelector('#find-period').textContent = period;
    resultImage.src = item.image;
    resultImage.alt = item.name;
    resultImage.dataset.id = item.id;
    result.showModal();
  }

  function move(now) {
    frame = 0;
    if (!pressed.size || result.open) return;
    let dx = 0;
    let dy = 0;
    for (const key of pressed) {
      const [x, y] = directions[key];
      dx += x;
      dy += y;
    }
    const length = Math.hypot(Math.sign(dx), Math.sign(dy));
    const dt = lastTime ? Math.min((now - lastTime) / 1000, .04) : 1 / 60;
    lastTime = now;
    if (length) {
      player.x += Math.sign(dx) * speed * dt / length;
      player.y += Math.sign(dy) * speed * dt / length;
      fit(player);
      place(character, player);
      updateNearby();
    }
    frame = requestAnimationFrame(move);
  }

  function stopMovement() {
    pressed.clear();
    cancelAnimationFrame(frame);
    frame = 0;
    lastTime = 0;
  }

  document.addEventListener('keydown', event => {
    if (result.open || event.altKey || event.ctrlKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    if (key === 'e') {
      if (!event.repeat && nearby && distance(player, nearby) <= pickupDistance) showFind(nearby);
      return;
    }
    if (!Object.hasOwn(directions, key)) return;
    event.preventDefault();
    pressed.add(key);
    if (!frame) {
      lastTime = 0;
      frame = requestAnimationFrame(move);
    }
  });
  document.addEventListener('keyup', event => {
    pressed.delete(event.key.toLowerCase());
    if (!pressed.size) stopMovement();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopMovement(); });
  addEventListener('blur', stopMovement);
  addEventListener('resize', () => {
    fit(player);
    place(character, player);
    for (const pool of Object.values(spawns)) {
      for (const object of pool) {
        fit(object);
        place(object.node, object);
      }
    }
    updateNearby();
  });
  place(character, player);
  watchTrashClock(({ time, period: next }) => {
    clock.textContent = time;
    clock.dateTime = time;
    switchPeriod(next);
  });
})();
