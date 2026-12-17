(() => {
  const clock = document.querySelector('#find-clock');
  const hint = document.querySelector('#hint');
  const enable = document.querySelector('#enable-location');
  const collect = document.querySelector('#collect-find');
  const result = document.querySelector('.result');
  const resultImage = document.querySelector('.result-image');
  const items = {
    banana: { name: 'Old Banana', type: 'waste', speciality: '+5 health', rarity: 'rare', image: '../images/finds-banana-natural.webp?v=brown' },
    recyclingBins: { name: 'Overflowing recycling bins', type: 'mixed recycling', speciality: '—', rarity: 'common', image: '../images/finds-recycling-bins.jpg' },
    cardboardBundle: { name: 'Cardboard bundle', type: 'cardboard', speciality: '—', rarity: 'common', image: '../images/finds-cardboard-bundle.jpg' },
    stackedBoxes: { name: 'Stacked boxes', type: 'cardboard', speciality: '—', rarity: 'common', image: '../images/finds-stacked-boxes.jpg' },
    greenBag: { name: 'Green rubbish bag', type: 'mixed waste', speciality: '—', rarity: 'common', image: '../images/finds-green-bag.jpg' }
  };
  const earthRadius = 6371000;
  const updateTimeout = 15000;
  const firstFixTimeout = 20000;
  const storageKey = 'trashy-finds-collected';
  const collected = new Set();
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (Array.isArray(saved)) {
      for (const id of saved) if (Object.hasOwn(items, id)) collected.add(id);
    }
  } catch { /* The hunt still works if browser storage is unavailable. */ }

  const field = document.querySelector('.hunt-field');
  const player = document.querySelector('.character');
  const marker = document.querySelector('.find');
  const markerImage = marker.querySelector('img');
  const rounds = {};
  let watch = null;
  let requestId = 0;
  let firstFixTimer;
  let staleTimer;
  let refreshTimer;
  let refreshing = false;
  const locationOptions = { enableHighAccuracy: true, maximumAge: 0, timeout: 8000 };
  let locationInterrupted = false;
  let readingNumber = 0;
  let fix;
  let pendingFix;
  let lastTimestamp = -Infinity;
  let period;
  let canCollect = false;

  function randomSpot([latitude, longitude], meters) {
    const bearing = 2 * Math.PI * Math.random();
    const distance = meters / earthRadius;
    const rad = Math.PI / 180;
    const lat = latitude * rad;
    const nextLat = Math.asin(Math.sin(lat) * Math.cos(distance) + Math.cos(lat) * Math.sin(distance) * Math.cos(bearing));
    const nextLng = longitude * rad + Math.atan2(Math.sin(bearing) * Math.sin(distance) * Math.cos(lat),
      Math.cos(distance) - Math.sin(lat) * Math.sin(nextLat));
    return [nextLat / rad, ((nextLng / rad + 540) % 360) - 180];
  }

  function startRound(initial) {
    const ids = Object.keys(items);
    const uncollected = ids.filter(id => !collected.has(id));
    const pool = uncollected.length ? uncollected : ids;
    const activeIds = Object.values(rounds).map(round => round.itemId);
    const available = pool.filter(id => !activeIds.includes(id));
    const candidates = available.length ? available : pool;
    const itemId = candidates[Math.floor(Math.random() * candidates.length)];
    const target = randomSpot(initial.position, 1);
    const heading = offsetMeters(initial.position, target);
    const length = Math.hypot(heading.east, heading.south);
    return {
      itemId,
      origin: initial.position,
      originAccuracy: initial.accuracy,
      originReading: initial.number,
      target,
      heading: { east: heading.east / length, south: heading.south / length },
      collected: false
    };
  }

  function showFind(round) {
    const item = items[round.itemId];
    round.collected = true;
    collected.add(round.itemId);
    try {
      localStorage.setItem(storageKey, JSON.stringify([...collected]));
    } catch { /* The current session still keeps the collection. */ }
    document.querySelector('#find-name').textContent = item.name;
    document.querySelector('#find-type').textContent = item.type;
    document.querySelector('#find-speciality').textContent = item.speciality;
    const rarity = document.querySelector('#find-rarity');
    rarity.textContent = item.rarity;
    rarity.dataset.rarity = item.rarity;
    document.querySelector('#find-period').textContent = period;
    resultImage.src = item.image;
    resultImage.alt = item.name;
    resultImage.dataset.id = round.itemId;
    result.showModal();
  }

  function offsetMeters([fromLat, fromLng], [toLat, toLng]) {
    const metersPerDegree = earthRadius * Math.PI / 180;
    const lngDelta = ((toLng - fromLng + 540) % 360) - 180;
    return {
      east: lngDelta * metersPerDegree * Math.cos((fromLat + toLat) * Math.PI / 360),
      south: (fromLat - toLat) * metersPerDegree
    };
  }

  function placeScene(round, position) {
    const { width, height } = field.getBoundingClientRect();
    const centerX = width / 2;
    const centerY = height / 2;
    const scale = Math.min(80, width * .18, height * .18);
    const target = offsetMeters(round.origin, round.target);
    const current = offsetMeters(round.origin, position);
    field.style.setProperty('--find-x', centerX + target.east * scale + 'px');
    field.style.setProperty('--find-y', centerY + target.south * scale + 'px');
    player.style.left = Math.max(32, Math.min(width - 32, centerX + current.east * scale)) + 'px';
    player.style.top = Math.max(32, Math.min(height - 32, centerY + current.south * scale)) + 'px';
  }

  function updateHunt() {
    canCollect = false;
    collect.hidden = true;
    if (!fix || !period) return;
    const round = rounds[period] ??= startRound(fix);
    const item = items[round.itemId];
    placeScene(round, fix.position);
    if (round.collected) {
      marker.hidden = true;
      hint.textContent = item.name + ' collected.';
      return;
    }
    const offset = offsetMeters(fix.position, round.target);
    const distance = Math.hypot(offset.east, offset.south);
    markerImage.src = item.image;
    marker.hidden = false;
    const shownDistance = distance < 10 ? distance.toFixed(1) : Math.round(distance);
    const description = item.name + ' · ' + shownDistance + ' m away.';
    if (locationInterrupted || performance.now() - fix.receivedAt >= updateTimeout) {
      hint.textContent = description + ' Waiting for a fresh location reading.';
      return;
    }

    const movement = offsetMeters(round.origin, fix.position);
    const toward = movement.east * round.heading.east + movement.south * round.heading.south;
    const noise = Math.hypot(round.originAccuracy, fix.accuracy);
    const minimumMovement = Math.max(.18, Math.min(.75, .04 * noise));
    const pickupRadius = Math.max(1, Math.min(2, fix.accuracy * .25));
    const later = fix.number > round.originReading;
    canCollect = later && toward >= minimumMovement && distance <= pickupRadius;
    collect.hidden = !canCollect;
    if (canCollect) {
      hint.textContent = description;
    } else if (noise > 5 && (!later || toward < minimumMovement)) {
      hint.textContent = description + ' Location is too rough to detect your steps (±' + Math.ceil(fix.accuracy) + ' m).';
    } else {
      hint.textContent = description + ' Walk toward the pulsing ring.';
    }
  }

  function stopTracking() {
    requestId++;
    clearTimeout(firstFixTimer);
    clearTimeout(staleTimer);
    clearInterval(refreshTimer);
    refreshing = false;
    if (watch !== null) navigator.geolocation.clearWatch(watch);
    watch = null;
    fix = null;
    pendingFix = null;
    lastTimestamp = -Infinity;
    canCollect = false;
    player.hidden = true;
    marker.hidden = true;
    enable.disabled = false;
    enable.hidden = false;
    collect.hidden = true;
    locationInterrupted = false;
    delete field.dataset.active;
    field.style.removeProperty('--find-x');
    field.style.removeProperty('--find-y');
  }

  function failLocation(message) {
    stopTracking();
    hint.textContent = message;
  }

  function stableReading(reading) {
    if (!fix) return reading;

    const noise = Math.max(reading.accuracy, fix.accuracy);
    const deadZone = Math.max(.06, Math.min(.14, noise * .02));
    const offset = offsetMeters(fix.position, reading.position);
    const distance = Math.hypot(offset.east, offset.south);
    if (distance <= deadZone) {
      pendingFix = null;
      return { ...fix, accuracy: reading.accuracy, receivedAt: reading.receivedAt };
    }

    const needsConfirmation = distance > Math.max(5, Math.min(12, noise * .35));
    if (needsConfirmation) {
      const gap = pendingFix && offsetMeters(pendingFix.position, reading.position);
      const agreement = Math.max(.7, Math.min(1.5, noise * .15));
      if (!gap || Math.hypot(gap.east, gap.south) > agreement) {
        pendingFix = reading;
        return { ...fix, receivedAt: reading.receivedAt };
      }
    }

    pendingFix = null;
    return reading;
  }

  function onLocation({ coords, timestamp }) {
    const { latitude, longitude, accuracy } = coords;
    if (![latitude, longitude, accuracy].every(Number.isFinite) || accuracy < 0) {
      failLocation('Your device could not provide a usable location. Click Enable location to try again.');
      return;
    }
    if (Number.isFinite(timestamp)) {
      if (timestamp <= lastTimestamp) return;
      lastTimestamp = timestamp;
    }
    clearTimeout(firstFixTimer);
    clearTimeout(staleTimer);
    locationInterrupted = false;
    fix = stableReading({ position: [latitude, longitude], accuracy, number: ++readingNumber, receivedAt: performance.now() });
    staleTimer = setTimeout(() => { locationInterrupted = true; updateHunt(); }, updateTimeout);
    player.hidden = false;
    field.dataset.active = 'true';
    enable.hidden = true;
    updateHunt();
  }

  function onError({ code }) {
    if (code === 1) {
      failLocation('Location access was denied. Allow it in your browser’s site settings, then click Enable location again.');
    } else if (fix) {
      locationInterrupted = true;
      updateHunt();
    } else if (code === 3) {
      failLocation('The location request timed out. Click Enable location to try again.');
    } else {
      failLocation('Your device could not determine its location. Check that location services are on, then click Enable location again.');
    }
  }

  function refreshLocation(id) {
    if (!fix || refreshing || document.hidden || !navigator.geolocation.getCurrentPosition) return;
    refreshing = true;
    const finish = position => {
      if (id !== requestId) return;
      refreshing = false;
      if (position) onLocation(position);
    };
    navigator.geolocation.getCurrentPosition(finish, () => finish(), locationOptions);
  }

  enable.addEventListener('click', () => {
    stopTracking();
    hint.textContent = 'Waiting for location…';
    if (!navigator.geolocation || !window.isSecureContext) {
      failLocation('Location is unavailable here. Open Trashy Finds directly in a browser using HTTPS, then try again.');
      return;
    }
    enable.disabled = true;
    const id = requestId;
    firstFixTimer = setTimeout(() => {
      if (id === requestId) onError({ code: 3 });
    }, firstFixTimeout);
    try {
      const handle = navigator.geolocation.watchPosition(
        position => { if (id === requestId) onLocation(position); },
        error => { if (id === requestId) onError(error); },
        { ...locationOptions, timeout: 15000 }
      );
      if (id === requestId) {
        watch = handle;
        refreshTimer = setInterval(() => refreshLocation(id), 2500);
      } else {
        navigator.geolocation.clearWatch(handle);
      }
    } catch (error) {
      onError({ code: error.name === 'SecurityError' ? 1 : 2 });
    }
  });

  addEventListener('pagehide', () => {
    stopTracking();
    hint.textContent = '';
  });
  addEventListener('focus', updateHunt);
  addEventListener('resize', updateHunt);
  collect.addEventListener('click', () => {
    updateHunt();
    if (!canCollect || !fix || result.open) return;
    showFind(rounds[period]);
    updateHunt();
  });
  watchTrashClock(({ time, period: next }) => {
    clock.textContent = time;
    clock.dateTime = time;
    if (period === next) return;
    period = next;
    document.documentElement.dataset.period = period;
    marker.hidden = true;
    updateHunt();
  });
})();
