(() => {
  'use strict';

  // Easy-to-adjust world settings. Coordinates stay attached to each find for
  // the whole round; only its screen position changes as the player walks.
  const SPAWN_MIN_METERS = 3;
  const SPAWN_MAX_METERS = 15;
  const COLLECTION_RADIUS_METERS = 2.5;
  const PIXELS_PER_METER = 12;
  const OBJECT_COUNT = 5;
  const OBJECT_HEIGHT_PX = 56;
  const MAX_COLLECTION_ACCURACY_METERS = 20;
  const LOCATION_STALE_MS = 20000;
  const STORAGE_KEY = 'trashy-finds-collected-v2';
  const EARTH_RADIUS_METERS = 6371000;

  const pools = {
    day: [
      { id: 'cardboard-bundle', name: 'Cardboard', image: '../images/finds-cardboard-bundle-portrait.jpg' },
      { id: 'recycling-bins', name: 'Recycling bins', image: '../images/finds-recycling-bins-portrait.jpg' }
    ],
    night: [
      { id: 'green-bag', name: 'Green bag', image: '../images/finds-green-bag-portrait.jpg' },
      { id: 'stacked-boxes', name: 'Stacked boxes', image: '../images/finds-stacked-boxes-portrait.jpg' }
    ]
  };

  const field = document.querySelector('.hunt-field');
  const layer = document.querySelector('.find-layer');
  const player = document.querySelector('.character');
  const clock = document.querySelector('#find-clock');
  const status = document.querySelector('#hunt-status');
  const objects = new Map();
  const sessionId = Math.random().toString(36).slice(2, 10);
  let objectNumber = 0;
  let period = null;
  let watchId = null;
  let fix = null;
  let sceneOrigin = null;
  let pendingJump = null;
  let staleTimer = null;
  let locationInterrupted = false;
  let lastTimestamp = -Infinity;
  let hasSpawned = false;

  function toRadians(degrees) { return degrees * Math.PI / 180; }
  function toDegrees(radians) { return radians * 180 / Math.PI; }

  function haversine(a, b) {
    const lat1 = toRadians(a.latitude);
    const lat2 = toRadians(b.latitude);
    const dLat = lat2 - lat1;
    const dLon = toRadians(b.longitude - a.longitude);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function localOffset(from, to) {
    const dLat = toRadians(to.latitude - from.latitude);
    const dLon = toRadians(to.longitude - from.longitude);
    const meanLat = toRadians((from.latitude + to.latitude) / 2);
    return {
      east: dLon * EARTH_RADIUS_METERS * Math.cos(meanLat),
      south: -dLat * EARTH_RADIUS_METERS
    };
  }

  function destination(origin, distance, bearing) {
    const angularDistance = distance / EARTH_RADIUS_METERS;
    const lat1 = toRadians(origin.latitude);
    const lon1 = toRadians(origin.longitude);
    const lat2 = Math.asin(Math.sin(lat1) * Math.cos(angularDistance)
      + Math.cos(lat1) * Math.sin(angularDistance) * Math.cos(bearing));
    const lon2 = lon1 + Math.atan2(Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(lat1),
      Math.cos(angularDistance) - Math.sin(lat1) * Math.sin(lat2));
    return { latitude: toDegrees(lat2), longitude: ((toDegrees(lon2) + 540) % 360) - 180 };
  }

  function chooseItem(activePeriod, avoidId = '') {
    const choices = pools[activePeriod] || pools.day;
    const alternatives = choices.filter(item => item.id !== avoidId);
    return (alternatives.length ? alternatives : choices)[Math.floor(Math.random() * (alternatives.length || choices.length))];
  }

  function newObject(origin, avoid = []) {
    let target;
    for (let attempt = 0; attempt < 100; attempt++) {
      const distance = SPAWN_MIN_METERS + Math.random() * (SPAWN_MAX_METERS - SPAWN_MIN_METERS);
      target = destination(origin, distance, Math.random() * Math.PI * 2);
      if (avoid.every(other => haversine(target, other.target) >= 6)) break;
    }
    const item = chooseItem(period || 'day');
    const id = `${sessionId}-${++objectNumber}`;
    const node = document.createElement('figure');
    node.className = 'find';
    node.setAttribute('aria-label', item.name);
    const image = document.createElement('img');
    image.src = item.image;
    image.alt = '';
    image.draggable = false;
    const distance = document.createElement('figcaption');
    distance.className = 'find-distance';
    distance.textContent = '';
    node.append(image, distance);
    layer.append(node);
    const object = { id, target, item, node, image, distance, bestDistance: haversine(origin, target), hasApproached: false };
    objects.set(id, object);
    return object;
  }

  function spawnInitialObjects(origin) {
    hasSpawned = true;
    sceneOrigin = { ...origin };
    for (let index = 0; index < OBJECT_COUNT; index++) {
      newObject(origin, [...objects.values()]);
    }
  }

  function replaceObject(oldObject) {
    objects.delete(oldObject.id);
    oldObject.node.remove();
    const others = [...objects.values()];
    newObject(fix.position, others);
  }

  function saveCollected(object) {
    try {
      const records = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      const safeRecords = Array.isArray(records) ? records : [];
      safeRecords.push({ id: object.id, item: object.item.id, at: new Date().toISOString() });
      localStorage.setItem(STORAGE_KEY, JSON.stringify(safeRecords.slice(-500)));
    } catch { /* The active hunt continues if storage is unavailable. */ }
  }

  function collectNearby() {
    if (!fix || fix.accuracy > MAX_COLLECTION_ACCURACY_METERS) return;
    for (const object of [...objects.values()]) {
      const distance = haversine(fix.position, object.target);
      if (distance < object.bestDistance - Math.max(.65, fix.accuracy * .12)) object.hasApproached = true;
      object.bestDistance = Math.min(object.bestDistance, distance);
      const radius = Math.max(COLLECTION_RADIUS_METERS, Math.min(5, fix.accuracy * .35));
      if (object.hasApproached && distance <= radius) {
        saveCollected(object);
        replaceObject(object);
      }
    }
  }

  function render() {
    if (!fix) return;
    const rect = field.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    player.style.setProperty('--art-height', `${OBJECT_HEIGHT_PX}px`);
    const playerOffset = localOffset(sceneOrigin, fix.position);
    player.style.left = `${cx + playerOffset.east * PIXELS_PER_METER}px`;
    player.style.top = `${cy + playerOffset.south * PIXELS_PER_METER}px`;
    for (const object of objects.values()) {
      const offset = localOffset(sceneOrigin, object.target);
      object.node.style.setProperty('--find-x', `${cx + offset.east * PIXELS_PER_METER}px`);
      object.node.style.setProperty('--find-y', `${cy + offset.south * PIXELS_PER_METER}px`);
      const meters = haversine(fix.position, object.target);
      object.distance.textContent = `${meters < 10 ? meters.toFixed(1) : Math.round(meters)} m`;
    }
  }

  function setStatus(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  function smoothingReading(reading) {
    if (!fix) return reading;
    const offset = localOffset(fix.position, reading.position);
    const movement = Math.hypot(offset.east, offset.south);
    const jumpLimit = Math.max(30, (fix.accuracy + reading.accuracy) * 3);
    if (movement > jumpLimit) {
      if (!pendingJump || haversine(pendingJump.position, reading.position) > Math.max(8, reading.accuracy * .5)) {
        pendingJump = reading;
        setStatus('GPS jump ignored while checking your position.');
        return null;
      }
      pendingJump = null;
      return reading;
    }
    pendingJump = null;
    if (movement < 8) {
      const ratio = .9;
      const metersPerDegree = Math.PI * EARTH_RADIUS_METERS / 180;
      const latitude = fix.position.latitude - offset.south * ratio / metersPerDegree;
      const longitude = fix.position.longitude + offset.east * ratio
        / (metersPerDegree * Math.cos(toRadians(fix.position.latitude)));
      return { ...reading, position: { latitude, longitude } };
    }
    return reading;
  }

  function onLocation(position) {
    const { latitude, longitude, accuracy } = position.coords;
    if (![latitude, longitude, accuracy].every(Number.isFinite) || accuracy < 0) {
      setStatus('Your device returned an unusable location. Check location services and reload Trashy Finds.');
      return;
    }
    if (Number.isFinite(position.timestamp)) {
      if (position.timestamp <= lastTimestamp) return;
      lastTimestamp = position.timestamp;
    }
    const reading = smoothingReading({
      position: { latitude, longitude }, accuracy,
      timestamp: position.timestamp, receivedAt: performance.now()
    });
    if (!reading) return;
    fix = reading;
    locationInterrupted = false;
    clearTimeout(staleTimer);
    staleTimer = setTimeout(() => {
      locationInterrupted = true;
      setStatus('Location stopped updating. Finds stay fixed while waiting for GPS.');
    }, LOCATION_STALE_MS);
    player.hidden = false;
    if (!hasSpawned && period) spawnInitialObjects(fix.position);
    collectNearby();
    render();
    if (fix.accuracy > MAX_COLLECTION_ACCURACY_METERS) {
      setStatus(`GPS accuracy ±${Math.round(fix.accuracy)} m. Finds are visible; collection is waiting for a clearer fix.`);
    } else if (!locationInterrupted) {
      setStatus('');
    }
  }

  function onError(error) {
    if (error.code === 1) {
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      watchId = null;
      setStatus('Location access was denied. Allow location in browser settings and reload Trashy Finds.');
    } else if (fix) {
      locationInterrupted = true;
      setStatus('Location signal interrupted. Finds remain fixed while GPS reconnects.');
    } else if (error.code === 3) {
      setStatus('Location request timed out. Check that location services are on, then reload Trashy Finds.');
    } else {
      setStatus('Location is unavailable. Check device location services and reload Trashy Finds.');
    }
  }

  function switchPeriod(next) {
    if (period === next) return;
    period = next;
    document.documentElement.dataset.period = period;
    for (const object of objects.values()) {
      object.item = chooseItem(period, object.item.id);
      object.image.src = object.item.image;
    }
    if (fix && !hasSpawned) spawnInitialObjects(fix.position);
    render();
  }

  function startLocation() {
    if (!navigator.geolocation || !window.isSecureContext) {
      setStatus('Location needs a secure HTTPS page and an available location service.');
      return;
    }
    try {
      watchId = navigator.geolocation.watchPosition(onLocation, onError, {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 15000
      });
    } catch {
      setStatus('Your browser could not start location tracking. Check location settings and reload Trashy Finds.');
    }
  }

  watchTrashClock(({ time, period: next }) => {
    clock.textContent = time;
    clock.dateTime = time;
    switchPeriod(next);
  });
  addEventListener('resize', render, { passive: true });
  addEventListener('pagehide', () => {
    clearTimeout(staleTimer);
    if (watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }, { once: true });
  startLocation();
})();

