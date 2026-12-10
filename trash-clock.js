function watchTrashClock(update) {
  function tick() {
    const date = new Date();
    const hour = date.getHours();
    const minute = date.getMinutes();
    const time = String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0');
    update({ time, period: hour >= 6 && hour < 18 ? 'day' : 'night' });
  }
  tick();
  setInterval(tick, 1000);
  addEventListener('pageshow', tick);
  document.addEventListener('visibilitychange', tick);
}
