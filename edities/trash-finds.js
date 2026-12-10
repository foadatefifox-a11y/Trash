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
  const captureRadius = 1;
  const spawnDistance = 1;
  const boundaryURL = 'https://data.stad.gent/api/v2/catalog/datasets/stadswijken-gent/exports/geojson';
  const maxCaptureAccuracy = 35;
  const maxSpawnAccuracy = 70;
  const storageKey = 'trashy-finds-collected';
  const collected = new Set();
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (Array.isArray(saved)) {
      for (const id of saved) if (Object.hasOwn(items, id)) collected.add(id);
    }
  } catch { /* The hunt still works if browser storage is unavailable. */ }

  let watch = null;
  const field = document.querySelector('.hunt-field');
  const player = document.querySelector('.character');
  const marker = document.querySelector('.find');
  const markerImage = marker.querySelector('img');
  let spawn;
  let spawnOrigin;
  let boundaries;
  let boundaryRequest;
  let fixSequence = 0;
  let fix;
  let period;
  let canCollect = false;
  let collectedHere = false;
  const rounds = {};

  function insideRing([latitude, longitude], ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x, y] = ring[i];
      const [otherX, otherY] = ring[j];
      if ((y > latitude) !== (otherY > latitude) &&
          longitude < (otherX - x) * (latitude - y) / (otherY - y) + x) inside = !inside;
    }
    return inside;
  }

  function inGent(position) {
    return boundaries.some(([outer, ...holes]) =>
      insideRing(position, outer) && !holes.some(ring => insideRing(position, ring)));
  }

  async function loadBoundaries() {
    const response = await fetch(boundaryURL);
    if (!response.ok) throw new Error('Ghent boundary data could not load');
    const data = await response.json();
    const polygons = data.features.flatMap(({ geometry }) => {
      if (geometry?.type === 'MultiPolygon') return geometry.coordinates;
      if (geometry?.type === 'Polygon') return [geometry.coordinates];
      return [];
    });
    if (!polygons.length) throw new Error('Ghent boundary data contained no polygons');
    return polygons;
  }

  function randomSpot([latitude, longitude]) {
    const bearing = 2 * Math.PI * Math.random();
    const distance = spawnDistance / 6371000;
    const rad = Math.PI / 180;
    const lat = latitude * rad;
    const nextLat = Math.asin(Math.sin(lat) * Math.cos(distance) + Math.cos(lat) * Math.sin(distance) * Math.cos(bearing));
    const nextLng = longitude * rad + Math.atan2(Math.sin(bearing) * Math.sin(distance) * Math.cos(lat),
      Math.cos(distance) - Math.sin(lat) * Math.sin(nextLat));
    return [nextLat / rad, ((nextLng / rad + 540) % 360) - 180];
  }

  function showFind(item) {
    collectedHere = true;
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
    const metersPerDegree = 6371000 * Math.PI / 180;
    return {
      east: (toLng - fromLng) * metersPerDegree * Math.cos((fromLat + toLat) * Math.PI / 360),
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
    newSpot.disabled = fix.accuracy > maxSpawnAccuracy;
    if (!spawn && !newSpot.disabled) {
      for (let attempt = 0; attempt < 16 && !spawn; attempt++) {
        const candidate = randomSpot(fix.position);
        if (inGent(candidate)) spawn = candidate;
      }
      if (!spawn) {
        hint.textContent = 'Walk farther inside Ghent to find a spot.';
        return;
      }
      spawnOrigin = fix.position;
    }
    if (!spawn) {
      hint.textContent = 'Waiting for a more accurate location (±' + Math.round(fix.accuracy) + ' m).';
      return;
    }
    markerImage.src = item.image;
    marker.hidden = collectedHere;
    const offset = offsetMeters(fix.position, spawn);
    placeMarker(offset);
    const distance = Math.hypot(offset.east, offset.south);
    const movement = offsetMeters(spawnOrigin, fix.position);
    const moved = Math.hypot(movement.east, movement.south) >= .5;
    canCollect = !collectedHere && moved && distance <= captureRadius && fix.accuracy <= maxCaptureAccuracy;
    if (collectedHere) hint.textContent = item.name + ' collected.';
    else if (canCollect) hint.textContent = 'Press E to collect ' + item.name + '.';
    else if (distance <= captureRadius && fix.accuracy > maxCaptureAccuracy) {
      hint.textContent = 'You’re close. A more accurate location is needed to collect this find (±' + Math.round(fix.accuracy) + ' m).';
    } else {
      hint.textContent = item.name + ' · ' + (distance < 10 ? distance.toFixed(1) : Math.round(distance)) + ' m away. Walk to the pulsing ring.';
    }
  }

  async function onLocation({ coords }) {
    const sequence = ++fixSequence;
    try {
      boundaries = await boundaryRequest;
    } catch {
      if (sequence !== fixSequence) return;
      stopTracking();
      boundaryRequest = null;
      hint.textContent = 'Could not load the Ghent boundary. Try enabling location again.';
      return;
    }
    if (sequence !== fixSequence) return;
    const position = [coords.latitude, coords.longitude];
    if (!inGent(position)) {
      fix = null;
      canCollect = false;
      player.hidden = true;
      marker.hidden = true;
      spawn = null;
      collectedHere = false;
      newSpot.hidden = true;
      hint.textContent = 'Trashy Finds is only available in Ghent.';
      return;
    }
    fix = { position, accuracy: coords.accuracy };
    player.hidden = false;
    enable.hidden = true;
    newSpot.hidden = false;
    updateHunt();
  }

  function onError(error) {
    if (error.code === 1) {
      stopTracking();
      hint.textContent = 'Location is blocked. Allow it in your browser’s site settings, then try again.';
    } else {
      hint.textContent = 'Waiting for your device to report its location. Check that location services are on.';
    }
  }

  function stopTracking() {
    if (watch !== null) navigator.geolocation.clearWatch(watch);
    watch = null;
    fixSequence++;
    fix = null;
    canCollect = false;
    spawn = null;
    collectedHere = false;
    player.hidden = true;
    marker.hidden = true;
    enable.disabled = false;
    enable.hidden = false;
    newSpot.hidden = true;
    hint.textContent = 'Use your location to start the hunt.';
  }

  enable.addEventListener('click', () => {
    if (!navigator.geolocation || !window.isSecureContext) {
      hint.textContent = 'This browser cannot share location here. Open Trashy Finds directly in your browser.';
      return;
    }
    if (!boundaryRequest) {
      boundaryRequest = loadBoundaries();
      boundaryRequest.catch(() => {});
    }
    enable.disabled = true;
    hint.textContent = 'Waiting for location access…';
    watch = navigator.geolocation.watchPosition(onLocation, onError, {
      enableHighAccuracy: true, maximumAge: 0, timeout: 15000
    });
  });
  newSpot.addEventListener('click', () => {
    if (!fix || fix.accuracy > maxSpawnAccuracy) return;
    marker.hidden = true;
    spawn = null;
    collectedHere = false;
    updateHunt();
  });
  addEventListener('pagehide', stopTracking);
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
    if (period) rounds[period] = { spawn, spawnOrigin, collectedHere };
    period = next;
    document.documentElement.dataset.period = period;
    marker.hidden = true;
    ({ spawn = null, spawnOrigin = null, collectedHere = false } = rounds[period] ?? {});
    updateHunt();
  });
})();
