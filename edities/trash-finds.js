(() => {
  const clock = document.querySelector('#find-clock');
  const hint = document.querySelector('#hint');
  const enable = document.querySelector('#enable-location');
  const newSpot = document.querySelector('#new-spot');
  const result = document.querySelector('.result');
  const resultImage = document.querySelector('.result-image');
  const items = {
    bottle: { name: 'Jupiler Bottle', type: 'glass', speciality: '−30 sanity', rarity: 'uncommon', period: 'night', image: '../images/finds-bottle.webp' },
    banana: { name: 'Old Banana', type: 'waste', speciality: '+5 health', rarity: 'rare', period: 'day', image: '../images/finds-banana-natural.webp?v=brown' }
  };
  const earthRadius = 6371000;
  const maxPlayableAccuracy = 60;
  const preciseAccuracy = 1;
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
  let fix;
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

  function startRound({ position, accuracy }) {
    const precise = accuracy <= preciseAccuracy;
    const spawnDistance = precise ? 1 : Math.max(8, Math.ceil(accuracy * 2.5));
    const pickupRadius = precise ? 1 : Math.max(3, Math.ceil(accuracy * 1.25));
    return {
      origin: position,
      target: randomSpot(position, spawnDistance),
      pickupRadius,
      maxAccuracy: precise ? preciseAccuracy : Math.min(maxPlayableAccuracy, accuracy * 1.5),
      minimumMovement: precise ? .5 : Math.max(1, pickupRadius / 2),
      collected: false
    };
  }

  function showFind(item) {
    rounds[period].collected = true;
    collected.add(item.period === 'day' ? 'banana' : 'bottle');
    try {
      localStorage.setItem(storageKey, JSON.stringify([...collected]));
    } catch { /* The current session still keeps the collection. */ }
    document.querySelector('#find-name').textContent = item.name;
    document.querySelector('#find-type').textContent = item.type;
    document.querySelector('#find-speciality').textContent = item.speciality;
    const rarity = document.querySelector('#find-rarity');
    rarity.textContent = item.rarity;
    rarity.dataset.rarity = item.rarity;
    document.querySelector('#find-period').textContent = item.period;
    resultImage.src = item.image;
    resultImage.alt = item.name;
    resultImage.dataset.id = item.period === 'day' ? 'banana' : 'bottle';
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

  function placeMarker(offset) {
    const rect = field.getBoundingClientRect();
    const pixelsPerMeter = 80;
    const maxX = Math.max(0, rect.width / 2 - 48);
    const maxY = Math.max(0, rect.height / 2 - 64);
    marker.style.setProperty('--east', Math.max(-maxX, Math.min(maxX, offset.east * pixelsPerMeter)) + 'px');
    marker.style.setProperty('--south', Math.max(-maxY, Math.min(maxY, offset.south * pixelsPerMeter)) + 'px');
  }

  function updateHunt() {
    canCollect = false;
    if (!fix || !period) return;
    const item = items[period === 'day' ? 'banana' : 'bottle'];
    newSpot.disabled = fix.accuracy > maxPlayableAccuracy;
    if (rounds[period]?.collected) {
      marker.hidden = true;
      hint.textContent = item.name + ' collected.';
      return;
    }
    if (fix.accuracy > maxPlayableAccuracy) {
      marker.hidden = true;
      hint.textContent = 'Location accuracy is ±' + Math.ceil(fix.accuracy) +
        ' m. Waiting for an estimate within ' + maxPlayableAccuracy + ' m so the hunt can track your movement.';
      return;
    }

    const round = rounds[period] ??= startRound(fix);
    const offset = offsetMeters(fix.position, round.target);
    const distance = Math.hypot(offset.east, offset.south);
    const movement = offsetMeters(round.origin, fix.position);
    const moved = Math.hypot(movement.east, movement.south) >= round.minimumMovement;
    markerImage.src = item.image;
    marker.hidden = false;
    placeMarker(offset);
    canCollect = moved && distance <= round.pickupRadius && fix.accuracy <= round.maxAccuracy;
    if (canCollect) {
      hint.textContent = 'Press E to collect ' + item.name + '.';
    } else if (distance <= round.pickupRadius && fix.accuracy > round.maxAccuracy) {
      hint.textContent = 'Location accuracy is ±' + Math.ceil(fix.accuracy) +
        ' m. Waiting for a more precise estimate for this spot. You can choose New nearby spot to use your current accuracy.';
    } else {
      const shownDistance = distance < 10 ? distance.toFixed(1) : Math.round(distance);
      hint.textContent = item.name + ' · ' + shownDistance + ' m away. Walk toward the pulsing ring.';
    }
  }

  function stopTracking() {
    requestId++;
    clearTimeout(firstFixTimer);
    if (watch !== null) navigator.geolocation.clearWatch(watch);
    watch = null;
    fix = null;
    canCollect = false;
    player.hidden = true;
    marker.hidden = true;
    enable.disabled = false;
    enable.hidden = false;
    newSpot.hidden = true;
  }

  function failLocation(message) {
    stopTracking();
    hint.textContent = message;
  }

  function onLocation({ coords }) {
    const { latitude, longitude, accuracy } = coords;
    if (![latitude, longitude, accuracy].every(Number.isFinite) || accuracy < 0) {
      failLocation('Your device could not provide a usable location. Click Enable location to try again.');
      return;
    }
    clearTimeout(firstFixTimer);
    fix = { position: [latitude, longitude], accuracy };
    player.hidden = false;
    enable.hidden = true;
    newSpot.hidden = false;
    updateHunt();
  }

  function onError({ code }) {
    if (code === 1) {
      failLocation('Location access was denied. Allow it in your browser’s site settings, then click Enable location again.');
    } else if (code === 3) {
      failLocation('The location request timed out. Click Enable location to try again.');
    } else {
      failLocation('Your device could not determine its location. Check that location services are on, then click Enable location again.');
    }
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
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
      );
      if (id === requestId) watch = handle;
      else navigator.geolocation.clearWatch(handle);
    } catch (error) {
      onError({ code: error.name === 'SecurityError' ? 1 : 2 });
    }
  });

  newSpot.addEventListener('click', () => {
    if (!fix || fix.accuracy > maxPlayableAccuracy) return;
    delete rounds[period];
    updateHunt();
  });
  addEventListener('pagehide', () => {
    stopTracking();
    hint.textContent = 'Enable location, then walk with your laptop to the find.';
  });
  addEventListener('focus', updateHunt);
  addEventListener('resize', updateHunt);
  document.addEventListener('keydown', event => {
    if (event.key.toLowerCase() !== 'e' || event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
        !canCollect || !fix || result.open) return;
    showFind(items[period === 'day' ? 'banana' : 'bottle']);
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
