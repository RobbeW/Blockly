/* Brand motion for the evaluation pages (Maze, Turtle, practice exam, digital exam).
 * Load after the app script. Needs no app changes: it watches the shared shell
 * (#gate, #question-nav, #question-panel).
 *  - The launch screen lives in common/launch.js (shared with the public pages).
 *  - Question change: three-dot loader with shimmer placeholders, then a fade-and-rise reveal.
 *    Re-renders of the same question (tabs, mode choice, typing) are left alone.
 *  - The marker behind the current question in the sidebar slides to the new question.
 * Reduced motion keeps the timing and uses fades only (see motion.css). A hidden tab skips motion.
 * © 2026 Robbe Wulgaert · AI in de Klas */
(() => {
  'use strict';
  const LOADER_MS = 450, REVEAL_MS = 300;
  const $ = id => document.getElementById(id);
  const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text) n.textContent = text; return n; };

  /* ---------- loader + reveal on question change ---------- */
  function watchPanel(panel, nav) {
    let lastKey = null, loader = null, hold = null, revealTimer = null;
    const headingKey = () => panel.querySelector('.question-heading h1')?.textContent.trim() || null;
    const label = first => {
      if (first) return 'Vragen klaarzetten…';
      const n = nav?.querySelector('[aria-current] .nav-number')?.textContent.trim();
      return n ? `Vraag ${n} laden…` : 'Overzicht laden…';
    };
    const build = text => {
      const box = el('div', 'aik-loader');
      const status = el('p', 'aik-loader__line');
      const dots = el('span', 'aik-loader__dots'); dots.setAttribute('aria-hidden', 'true'); dots.append(el('i'), el('i'), el('i'));
      const words = el('span', null, text); words.setAttribute('role', 'status');
      status.append(dots, words);
      box.append(status, el('div', 'aik-skeleton aik-skeleton--title'), el('div', 'aik-skeleton aik-skeleton--block'), el('div', 'aik-skeleton aik-skeleton--wide'));
      return box;
    };
    const finish = () => {
      hold = null;
      loader?.remove(); loader = null;
      panel.removeAttribute('aria-busy');
      panel.classList.remove('aik-reveal'); void panel.offsetWidth; panel.classList.add('aik-reveal');
      clearTimeout(revealTimer);
      revealTimer = setTimeout(() => panel.classList.remove('aik-reveal'), REVEAL_MS);
    };
    const start = first => {
      if (document.hidden) return;
      clearTimeout(revealTimer); panel.classList.remove('aik-reveal');
      if (loader) loader.querySelector('[role=status]').textContent = label(first); // latest wins: keep one loader, restart its time
      else loader = build(label(first));
      if (!loader.isConnected) panel.append(loader);
      panel.setAttribute('aria-busy', 'true');
      clearTimeout(hold);
      hold = setTimeout(finish, LOADER_MS);
    };
    new MutationObserver(() => {
      const key = headingKey();
      if (loader && !loader.isConnected && hold) panel.append(loader); // the app re-rendered during the loader
      if (key === null || key === lastKey) return;
      const first = lastKey === null;
      lastKey = key;
      start(first);
    }).observe(panel, { childList: true });
  }

  /* ---------- sliding marker in the question list ---------- */
  function watchNav(nav) {
    nav.classList.add('aik-nav');
    let prev = null, indicator = null;
    const measure = button => ({ x: button.offsetLeft, y: button.offsetTop, w: button.offsetWidth, h: button.offsetHeight });
    const paint = p => { indicator.style.width = p.w + 'px'; indicator.style.height = p.h + 'px'; indicator.style.transform = `translate(${p.x}px, ${p.y}px)`; };
    // FLIP: size at the new button at once, then start from the old button's place and size via transform only.
    const invert = (from, to) => `translate(${from.x}px, ${from.y}px) scale(${from.w / to.w}, ${from.h / to.h})`;
    const place = animate => {
      const current = nav.querySelector('.nav-button[aria-current]');
      if (!current) { indicator?.remove(); prev = null; return; }
      if (!indicator) { indicator = el('span', 'aik-nav-indicator'); indicator.setAttribute('aria-hidden', 'true'); }
      if (!indicator.isConnected) nav.prepend(indicator); // the app re-renders the list: put the marker back
      const next = measure(current);
      const same = prev && prev.x === next.x && prev.y === next.y && prev.w === next.w && prev.h === next.h;
      if (animate && same) return; // nothing moved: leave a running slide alone
      indicator.style.transition = 'none';
      paint(next);
      if (animate && prev && !document.hidden) {
        if (reduced()) indicator.animate?.([{ opacity: .45 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
        else {
          indicator.style.transform = invert(prev, next); void indicator.offsetWidth;
          indicator.style.transition = '';
          indicator.style.transform = `translate(${next.x}px, ${next.y}px)`;
        }
      }
      void indicator.offsetWidth; indicator.style.transition = '';
      prev = next;
    };
    // Ignore the records caused by putting the marker itself back.
    const onlyMarker = list => list.every(m => [...m.addedNodes, ...m.removedNodes].every(n => n === indicator));
    new MutationObserver(list => { if (!onlyMarker(list)) place(true); }).observe(nav, { childList: true });
    let resizeTimer;
    window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => place(false), 80); });
    // The exam layout starts hidden: measure again once it becomes visible.
    const exam = $('exam');
    if (exam) new MutationObserver(() => { if (!exam.hidden) place(false); }).observe(exam, { attributes: true, attributeFilter: ['hidden'] });
  }

  /* ---------- skip link to the visible main region ---------- */
  function addSkipLink() {
    const regions = ['gate', 'question-panel'].map($).filter(Boolean);
    if (!regions.length || document.querySelector('.aik-skip')) return;
    const link = el('a', 'aik-skip', 'Spring naar de toets');
    link.href = '#' + regions[0].id;
    link.addEventListener('click', event => {
      const target = regions.find(region => region.getClientRects().length);
      if (!target) return;
      event.preventDefault();
      if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
      target.focus();
      target.scrollIntoView({ block: 'start' });
    });
    document.body.prepend(link);
  }

  function init() {
    addSkipLink();
    const panel = $('question-panel'), nav = $('question-nav');
    if (panel) watchPanel(panel, nav);
    if (nav) watchNav(nav);
  }
  // Run after the apps' own DOMContentLoaded set-up, so the gate title is final.
  let started = false;
  const go = () => { if (!started) { started = true; init(); } };
  if (document.readyState === 'complete') go();
  else { document.addEventListener('DOMContentLoaded', go); window.addEventListener('load', go); }
})();
