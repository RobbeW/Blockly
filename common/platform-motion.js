/* Motion patterns for the learning platform (platform.html).
 *  - The marker behind the active exercise tab slides to the new tab (FLIP, transform only).
 *  - A mode switch shows a short loader with shimmer placeholders over the already-rendered
 *    exercise, then the panels fade and rise 8 px. The switch itself is not delayed and input
 *    is never blocked: the loader ignores pointer events.
 *  - Latest wins: a newer switch reuses the loader and restarts its time.
 * Reduced motion keeps the timing and uses fades only (see platform-motion.css).
 * © 2026 Robbe Wulgaert · AI in de Klas */
(() => {
  'use strict';
  const LOADER_MS = 450, REVEAL_MS = 300;
  const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text) n.textContent = text; return n; };

  function init() {
    const tabs = document.querySelector('.tabs[role=tablist]');
    const main = document.getElementById('main');
    if (!tabs || !main) return;

    /* ---------- sliding indicator ---------- */
    const indicator = el('span', 'tab-indicator'); indicator.setAttribute('aria-hidden', 'true');
    tabs.prepend(indicator);
    tabs.classList.add('has-indicator');
    let prev = null;
    const active = () => tabs.querySelector('.tab.active');
    const place = animate => {
      const tab = active();
      if (!tab) { indicator.style.opacity = '0'; prev = null; return; }
      indicator.style.opacity = '';
      const next = { x: tab.offsetLeft, y: tab.offsetTop, w: tab.offsetWidth, h: tab.offsetHeight };
      indicator.style.transition = 'none';
      indicator.style.width = next.w + 'px';
      indicator.style.height = next.h + 'px';
      const moved = animate && prev && !document.hidden && (prev.x !== next.x || prev.y !== next.y || prev.w !== next.w);
      if (moved && !reduced()) {
        // FLIP: start where the old tab was, then let the transform run to the new tab.
        indicator.style.transform = `translate(${prev.x}px, ${prev.y}px) scale(${prev.w / next.w}, ${prev.h / next.h})`;
        void indicator.offsetWidth;
        indicator.style.transition = '';
      } else if (moved) {
        indicator.animate?.([{ opacity: .45 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
      }
      indicator.style.transform = `translate(${next.x}px, ${next.y}px)`;
      prev = next;
    };
    place(false);

    /* ---------- loader + reveal ---------- */
    let loader = null, hold = 0, revealTimer = 0, ready = false;
    const label = () => {
      const name = (active()?.textContent || '').trim();
      const english = /^en/i.test(document.documentElement.lang || '');
      return english ? `Setting up ${name}…` : `${name} klaarzetten…`;
    };
    const finish = () => {
      hold = 0;
      loader?.remove(); loader = null;
      main.removeAttribute('aria-busy');
      main.classList.remove('pf-reveal'); void main.offsetWidth; main.classList.add('pf-reveal');
      clearTimeout(revealTimer);
      revealTimer = setTimeout(() => main.classList.remove('pf-reveal'), REVEAL_MS);
    };
    const start = () => {
      if (document.hidden) return;
      clearTimeout(revealTimer); main.classList.remove('pf-reveal');
      if (!loader) {
        loader = el('div', 'pf-loader'); loader.setAttribute('translate', 'no');
        const line = el('p', 'pf-loader__line');
        const dots = el('span', 'pf-loader__dots'); dots.setAttribute('aria-hidden', 'true'); dots.append(el('i'), el('i'), el('i'));
        const words = el('span'); words.setAttribute('role', 'status');
        line.append(dots, words);
        loader.append(line, el('div', 'pf-skeleton'), el('div', 'pf-skeleton'));
        main.append(loader);
      }
      loader.querySelector('[role=status]').textContent = label(); // latest wins: one loader, newest label
      main.setAttribute('aria-busy', 'true');
      clearTimeout(hold);
      hold = setTimeout(finish, LOADER_MS);
    };

    let current = active();
    new MutationObserver(() => {
      const now = active();
      if (now === current) return;
      current = now;
      place(true);
      if (ready) start(); // the mode restored during page start-up gets no loader
    }).observe(tabs, { subtree: true, attributes: true, attributeFilter: ['class'] });

    // Language and theme changes alter tab widths: re-measure without animating.
    let resizeTimer = 0;
    const remeasure = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => place(false), 80); };
    window.addEventListener('resize', remeasure);
    new MutationObserver(remeasure).observe(tabs, { subtree: true, characterData: true, childList: true });
    document.fonts?.ready.then(() => place(false));
    const markReady = () => { ready = true; place(false); };
    if (document.readyState === 'complete') markReady(); else window.addEventListener('load', markReady);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
