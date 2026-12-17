(() => {
  const script = document.currentScript;
  const icon = new URL('../images/scroll-arrow-white.png', script.src).href;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const directions = {
    x: [['left', -1], ['right', 1]],
    y: [['up', -1], ['down', 1]]
  };

  for (const target of document.querySelectorAll('[data-scroll-arrows]')) {
    if (!target.id) target.id = 'scrollable-content';
    const controls = document.createElement('div');
    controls.className = 'scroll-arrows';
    if (target.classList.contains('materials')) controls.classList.add('for-materials');
    controls.setAttribute('role', 'group');
    controls.setAttribute('aria-label', 'Scroll controls');
    const buttons = [];
    const paged = target.classList.contains('screens');

    for (const axis of target.dataset.scrollArrows) {
      const horizontal = axis === 'x';
      const offset = horizontal ? 'scrollLeft' : 'scrollTop';
      const extent = horizontal ? 'scrollWidth' : 'scrollHeight';
      const viewport = horizontal ? 'clientWidth' : 'clientHeight';
      for (const [direction, sign] of directions[axis]) {
        const button = document.createElement('button');
        const image = document.createElement('img');
        button.type = 'button';
        button.className = 'scroll-' + direction;
        button.setAttribute('aria-label', 'Scroll ' + direction);
        button.setAttribute('aria-controls', target.id);
        image.src = icon;
        image.alt = '';
        image.draggable = false;
        button.append(image);
        controls.append(button);
        buttons.push({ button, sign, offset, extent, viewport });
        button.addEventListener('click', () => {
          const size = target[viewport];
          if (!size) return;
          const destination = paged
            ? (Math.round(target[offset] / size) + sign) * size
            : target[offset] + sign * Math.round(size * .75);
          target.scrollTo({
            [horizontal ? 'left' : 'top']: destination,
            behavior: reducedMotion.matches ? 'instant' : 'smooth'
          });
        });
      }
    }

    function sync() {
      for (const { button, sign, offset, extent, viewport } of buttons) {
        const limit = target[extent] - target[viewport];
        button.hidden = limit <= 1;
        button.disabled = sign < 0 ? target[offset] <= 1 : target[offset] >= limit - 1;
      }
    }

    target.classList.add('arrow-scroll-target');
    document.body.append(controls);
    target.addEventListener('scroll', sync, { passive: true });
    addEventListener('resize', sync, { passive: true });
    addEventListener('load', sync, { once: true });
    new MutationObserver(sync).observe(target, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    sync();
  }
})();
