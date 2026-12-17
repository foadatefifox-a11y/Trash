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
  const MAX_COLLECTION_ACCURACY_METERS = 65;
  const FIX_STALE_MS = 14000;
  const LOCATION_OPTIONS = { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 };
  const STORAGE_KEY = 'trashy-finds-collected-v2';
  const EARTH_RADIUS_METERS = 6371000;

  const pools = {
    day: [
      { id: 'single-bag-02', name: 'Trash bag', image: '../images/finds-single-bags/02.webp' },
      { id: 'single-bag-03', name: 'Trash bag', image: '../images/finds-single-bags/03.webp' },
      { id: 'single-bag-04', name: 'Trash bag', image: '../images/finds-single-bags/04.webp' },
      { id: 'single-bag-05', name: 'Trash bag', image: '../images/finds-single-bags/05.webp' },
      { id: 'single-bag-06', name: 'Trash bag', image: '../images/finds-single-bags/06.webp' },
      { id: 'single-bag-07', name: 'Trash bag', image: '../images/finds-single-bags/07.webp' },
      { id: 'single-bag-08', name: 'Trash bag', image: '../images/finds-single-bags/08.webp' },
      { id: 'single-bag-09', name: 'Trash bag', image: '../images/finds-single-bags/09.webp' },
      { id: 'single-bag-10', name: 'Trash bag', image: '../images/finds-single-bags/10.webp' },
      { id: 'cardboard-bundle', name: 'Cardboard', image: '../images/finds-cardboard-bundle-portrait.jpg' },
      { id: 'recycling-bins', name: 'Recycling bins', image: '../images/finds-recycling-bins-portrait.jpg' }
    ],
    night: [
      { id: 'street-bag-01', name: 'Trash bag', image: '../images/finds-street-bags/01.webp' },
      { id: 'street-bag-02', name: 'Trash bag', image: '../images/finds-street-bags/02.webp' },
      { id: 'street-bag-03', name: 'Trash bag', image: '../images/finds-street-bags/03.webp' },
      { id: 'street-bag-04', name: 'Trash bag', image: '../images/finds-street-bags/04.webp' },
      { id: 'street-bag-05', name: 'Trash bag', image: '../images/finds-street-bags/05.webp' },
      { id: 'street-bag-06', name: 'Trash bag', image: '../images/finds-street-bags/06.webp' },
      { id: 'street-bag-07', name: 'Trash bag', image: '../images/finds-street-bags/07.webp' },
      { id: 'street-bag-08', name: 'Trash bag', image: '../images/finds-street-bags/08.webp' },
      { id: 'street-bag-09', name: 'Trash bag', image: '../images/finds-street-bags/09.webp' },
      { id: 'street-bag-10', name: 'Trash bag', image: '../images/finds-street-bags/10.webp' },
      { id: 'single-bag-01', name: 'Trash bag', image: '../images/finds-single-bags/01.webp' },
      { id: 'green-bag', name: 'Green bag', image: '../images/finds-green-bag-portrait.jpg' },
      { id: 'stacked-boxes', name: 'Stacked boxes', image: '../images/finds-stacked-boxes-portrait.jpg' }
    ]
  };

  const field = document.querySelector('.hunt-field');
  const layer = document.querySelector('.find-layer');
  const player = document.querySelector('.character');
  const retry = document.querySelector('.location-retry');
  const clock = document.querySelector('#find-clock');
  const objects = new Map();
  const sessionId = Math.random().toString(36).slice(2, 10);
  let objectNumber = 0;
  let period = null;
  let watchId = null;
  let fix = null;
  let lastReading = null;
  let locationGeneration = 0;
  let lastUpdate = 0;
  let pendingJump = null;
  let refreshTimer = null;
  let refreshInProgress = false;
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
    const dLon = toRadians(((to.longitude - from.longitude + 540) % 360) - 180);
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
    const accuracy = Math.min(fix.accuracy, MAX_COLLECTION_ACCURACY_METERS);
    const minDistance = Math.max(SPAWN_MIN_METERS, Math.min(42, accuracy * .72));
    const maxDistance = Math.max(SPAWN_MAX_METERS, minDistance + 8);
    let target;
    for (let attempt = 0; attempt < 100; attempt++) {
      const distance = minDistance + Math.random() * (maxDistance - minDistance);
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
    node.append(image);
    layer.append(node);
    const object = { id, target, item, node, image, spawnDistance: haversine(origin, target), arrivalCount: 0 };
    objects.set(id, object);
    return object;
  }

  function spawnInitialObjects(origin) {
    hasSpawned = true;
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
    for (const object of [...objects.values()]) {
      if (fix.accuracy > MAX_COLLECTION_ACCURACY_METERS) {
        object.arrivalCount = 0;
        continue;
      }
      const distance = haversine(fix.position, object.target);
      const requiredProgress = Math.max(1, fix.accuracy * .34);
      const radius = Math.max(COLLECTION_RADIUS_METERS, Math.min(24, fix.accuracy * .48));
      if (distance > radius || object.spawnDistance - distance < requiredProgress) {
        object.arrivalCount = 0;
        continue;
      }
      if (++object.arrivalCount >= 2) {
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
    const halfWidth = Math.max(1, cx - OBJECT_HEIGHT_PX / 2 - 8);
    const halfHeight = Math.max(1, cy - OBJECT_HEIGHT_PX / 2 - 52);
    let edgeGuide = null;
    layer.style.setProperty('--art-height', `${OBJECT_HEIGHT_PX}px`);
    player.style.setProperty('--art-height', `${OBJECT_HEIGHT_PX}px`);
    for (const object of objects.values()) {
      const offset = localOffset(fix.position, object.target);
      const x = offset.east * PIXELS_PER_METER;
      const y = offset.south * PIXELS_PER_METER;
      const edgeRatio = Math.max(Math.abs(x) / halfWidth, Math.abs(y) / halfHeight);
      const offscreen = edgeRatio > 1;
      object.node.hidden = offscreen;
      object.node.classList.toggle('offscreen', offscreen);
      if (!offscreen) {
        object.node.style.setProperty('--find-x', `${cx + x}px`);
        object.node.style.setProperty('--find-y', `${cy + y}px`);
      } else {
        const distance = Math.hypot(x, y);
        if (!edgeGuide || distance < edgeGuide.distance) {
          edgeGuide = { object, x, y, edgeRatio, distance };
        }
      }
    }
    if (edgeGuide) {
      const { object, x, y, edgeRatio } = edgeGuide;
      object.node.style.setProperty('--find-x', `${cx + x / edgeRatio}px`);
      object.node.style.setProperty('--find-y', `${cy + y / edgeRatio}px`);
      object.node.style.setProperty('--bearing', `${Math.atan2(y, x)}rad`);
      object.node.hidden = false;
    }
  }

  function verifyJump(reading) {
    if (!lastReading) return true;
    const seconds = Math.max(1, (reading.timestamp - lastReading.timestamp) / 1000);
    const uncertainty = Math.min(40, Math.max(lastReading.accuracy, reading.accuracy));
    const jumpLimit = Math.max(25, seconds * 5 + uncertainty);
    if (haversine(lastReading.position, reading.position) <= jumpLimit) {
      pendingJump = null;
      return true;
    }
    if (pendingJump && haversine(pendingJump.position, reading.position) <= Math.max(8, reading.accuracy * .4)) {
      pendingJump = null;
      return true;
    }
    pendingJump = reading;
    return false;
  }

  function onLocation(position) {
    const { latitude, longitude, accuracy } = position.coords;
    if (![latitude, longitude, accuracy].every(Number.isFinite) || accuracy < 0) return;
    const timestamp = Number.isFinite(position.timestamp) ? position.timestamp : Date.now();
    if (timestamp <= lastTimestamp) return;
    lastTimestamp = timestamp;
    const reading = { position: { latitude, longitude }, accuracy, timestamp };
    if (!verifyJump(reading)) return;
    lastReading = reading;
    lastUpdate = Date.now();
    retry.hidden = true;

    if (!fix) {
      fix = reading;
    } else {
      const offset = localOffset(fix.position, reading.position);
      const movement = Math.hypot(offset.east, offset.south);
      const deadZone = Math.max(.45, Math.min(4, accuracy * .09));
      if (movement > deadZone) {
        const bearing = Math.atan2(offset.east, -offset.south);
        const weight = accuracy <= 12 ? .82 : .52;
        fix = { ...reading, position: destination(fix.position, movement * weight, bearing) };
      } else {
        fix = { ...reading, position: fix.position };
      }
    }

    player.hidden = false;
    if (!hasSpawned && period) spawnInitialObjects(fix.position);
    collectNearby();
    render();
  }

  function showRetry(label, hint) {
    retry.textContent = label;
    retry.title = hint;
    retry.hidden = false;
  }

  function onError(error) {
    if (error.code === 1) {
      stopLocation();
      showRetry('Enable location', 'Allow location for this site in your browser and check that device location is on.');
    } else if (!fix || Date.now() - lastUpdate >= FIX_STALE_MS) {
      showRetry('Retry location', 'The device has stopped sending location updates.');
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

  function stopLocation() {
    locationGeneration++;
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
    clearInterval(refreshTimer);
    refreshTimer = null;
    refreshInProgress = false;
  }

  function startLocation() {
    if (!navigator.geolocation || !window.isSecureContext) {
      showRetry('Location unavailable', 'Open Trashy Finds in an HTTPS browser tab with location support.');
      return;
    }
    stopLocation();
    const generation = locationGeneration;
    const onFix = position => {
      if (generation === locationGeneration) onLocation(position);
    };
    const onFailure = error => {
      if (generation === locationGeneration) onError(error);
    };
    retry.hidden = true;
    try {
      watchId = navigator.geolocation.watchPosition(onFix, onFailure, LOCATION_OPTIONS);
    } catch (error) {
      showRetry('Enable location', 'Check that your browser and device allow location.');
      return;
    }

    const startedAt = Date.now();
    refreshTimer = setInterval(() => {
      if (document.hidden || generation !== locationGeneration) return;
      const age = Date.now() - Math.max(startedAt, lastUpdate);
      if (age >= FIX_STALE_MS) {
        showRetry('Retry location', 'The device has stopped sending location updates.');
      }
      if (age < 4000 || refreshInProgress) return;
      refreshInProgress = true;
      navigator.geolocation.getCurrentPosition(
        position => {
          if (generation !== locationGeneration) return;
          refreshInProgress = false;
          onFix(position);
        },
        error => {
          if (generation !== locationGeneration) return;
          refreshInProgress = false;
          onFailure(error);
        },
        LOCATION_OPTIONS
      );
    }, 2000);
  }

  watchTrashClock(({ time, period: next }) => {
    clock.textContent = time;
    clock.dateTime = time;
    switchPeriod(next);
  });
  addEventListener('resize', render, { passive: true });
  retry.addEventListener('click', startLocation);
  addEventListener('pagehide', stopLocation);
  addEventListener('pageshow', event => {
    if (event.persisted) startLocation();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && watchId !== null && Date.now() - lastUpdate >= FIX_STALE_MS) {
      startLocation();
    }
  });
  startLocation();

})();

