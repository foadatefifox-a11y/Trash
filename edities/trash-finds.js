(() => {
  const hunt = document.querySelector('.hunt');
  const character = document.querySelector('.character');
  const result = document.querySelector('.result');
  const resultImage = document.querySelector('.result-image');
  const findName = document.querySelector('#find-name');
  const findType = document.querySelector('#find-type');
  const findSpeciality = document.querySelector('#find-speciality');
  const findRarity = document.querySelector('#find-rarity');
  const findPeriod = document.querySelector('#find-period');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const items = {
    bottle: { name: 'Jupiler Bottle', type: 'glass', speciality: '−30 sanity', rarity: 'uncommon', period: 'night', x: .185, y: .28 },
    banana: { name: 'Old Banana', type: 'waste', speciality: '+5 health', rarity: 'rare', period: 'day', x: .875, y: .43 }
  };
  const finds = [...document.querySelectorAll('.find')].map(button => ({
    ...items[button.dataset.id], id: button.dataset.id, button
  }));
  const storageKey = 'trashy-finds-collected';
  const collected = new Set();
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (Array.isArray(saved)) {
      for (const id of saved) if (Object.hasOwn(items, id)) collected.add(id);
    }
  } catch { /* The hunt still works if browser storage is unavailable. */ }

  let period;
  let destination;
  let movement = 0;
  let previousFrame = 0;
  let player = { x: .5, y: .86 };

  function pinPosition(find) {
    const bounds = hunt.getBoundingClientRect();
    const margin = (find.button.offsetWidth / 2 + 14) / Math.max(1, bounds.width);
    return { x: Math.max(margin, Math.min(1 - margin, find.x)), y: find.y };
  }

  function place(element, { x, y }) {
    element.style.left = x * 100 + '%';
    element.style.top = y * 100 + '%';
  }

  function updateFinds() {
    const hour = new Date().getHours();
    period = hour >= 6 && hour < 18 ? 'day' : 'night';
    document.documentElement.dataset.period = period;
    for (const find of finds) {
      find.button.hidden = find.period !== period;
      const found = collected.has(find.id);
      find.button.dataset.found = String(found);
      find.button.setAttribute('aria-label', (found ? 'View collected ' : 'Walk to ') + find.name);
      if (!find.button.hidden) place(find.button, pinPosition(find));
    }
  }

  function showFind(find) {
    destination = null;
    collected.add(find.id);
    try {
      localStorage.setItem(storageKey, JSON.stringify([...collected]));
    } catch { /* The current session still keeps the collection. */ }
    findName.textContent = find.name;
    findType.textContent = find.type;
    findSpeciality.textContent = find.speciality;
    findRarity.textContent = find.rarity;
    findRarity.dataset.rarity = find.rarity;
    findPeriod.textContent = find.period;
    resultImage.src = find.button.querySelector('img').src;
    resultImage.alt = find.name;
    resultImage.dataset.id = find.id;
    updateFinds();
    result.showModal();
  }

  function checkNearby(bounds) {
    for (const find of finds) {
      if (find.period !== period || collected.has(find.id)) continue;
      const target = pinPosition(find);
      const distance = Math.hypot((target.x - player.x) * bounds.width, (target.y - player.y) * bounds.height);
      if (distance <= find.button.offsetWidth * .44) {
        showFind(find);
        return;
      }
    }
  }

  function step(now) {
    movement = 0;
    if (!destination || result.open) return;
    const bounds = hunt.getBoundingClientRect();
    const dx = (destination.x - player.x) * bounds.width;
    const dy = (destination.y - player.y) * bounds.height;
    const distance = Math.hypot(dx, dy);
    const dt = previousFrame ? Math.min((now - previousFrame) / 1000, .04) : 1 / 60;
    previousFrame = now;
    const speed = Math.max(155, Math.min(bounds.width, bounds.height) * .48);
    const fraction = distance ? Math.min(1, speed * dt / distance) : 1;
    player = { x: player.x + (destination.x - player.x) * fraction, y: player.y + (destination.y - player.y) * fraction };
    if (fraction === 1) destination = null;
    place(character, player);
    checkNearby(bounds);
    if (destination) movement = requestAnimationFrame(step);
  }

  function walkTo(x, y) {
    if (result.open) return;
    destination = { x: Math.max(.035, Math.min(.965, x)), y: Math.max(.045, Math.min(.955, y)) };
    if (reducedMotion.matches) {
      player = destination;
      destination = null;
      place(character, player);
      checkNearby(hunt.getBoundingClientRect());
    } else if (!movement) {
      previousFrame = 0;
      movement = requestAnimationFrame(step);
    }
  }

  for (const find of finds) {
    find.button.addEventListener('click', event => {
      event.stopPropagation();
      if (find.period !== period) return;
      if (collected.has(find.id)) {
        showFind(find);
      } else {
        const { x, y } = pinPosition(find);
        walkTo(x, y);
      }
    });
  }

  hunt.addEventListener('click', event => {
    hunt.focus({ preventScroll: true });
    const bounds = hunt.getBoundingClientRect();
    walkTo((event.clientX - bounds.left) / bounds.width, (event.clientY - bounds.top) / bounds.height);
  });

  const directions = {
    ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1]
  };
  document.addEventListener('keydown', event => {
    if (result.open || event.altKey || event.ctrlKey || event.metaKey) return;
    const direction = directions[event.key.toLowerCase()] ?? directions[event.key];
    if (!direction) return;
    event.preventDefault();
    const bounds = hunt.getBoundingClientRect();
    walkTo(player.x + direction[0] * 38 / bounds.width, player.y + direction[1] * 38 / bounds.height);
  });

  result.addEventListener('close', () => hunt.focus({ preventScroll: true }));
  addEventListener('resize', updateFinds);
  addEventListener('focus', updateFinds);
  setInterval(updateFinds, 30000);
  place(character, player);
  updateFinds();
})();
