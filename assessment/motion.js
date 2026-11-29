/* Brand motion for the evaluation pages (Maze, Turtle, practice exam, digital exam).
 * Load after the app script. Needs no app changes: it watches the shared shell
 * (#gate, #question-nav, #question-panel).
 *  - Launch on page load (skip with any key, click or touch).
 *  - Question change: three-dot loader with shimmer placeholders, then a fade-and-rise reveal.
 *    Re-renders of the same question (tabs, mode choice, typing) are left alone.
 *  - The marker behind the current question in the sidebar slides to the new question.
 * Reduced motion keeps the timing and uses fades only (see motion.css). A hidden tab skips motion.
 * © 2026 Robbe Wulgaert · AI in de Klas */
(() => {
  'use strict';
  const LAUNCH_HOLD = 1400, LAUNCH_LEAVE = 240, LOADER_MS = 450, REVEAL_MS = 300;
  const $ = id => document.getElementById(id);
  const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text) n.textContent = text; return n; };

  /* ---------- launch ---------- */
  function launch() {
    if (document.hidden || !document.body) return;
    const caption = ($('gate-title')?.textContent || document.title || '').trim();
    const mark = el('div', 'aik-launch__mark'); mark.setAttribute('aria-hidden', 'true');
    ['top', 'spine', 'foot', 'a', 'b', 'dot'].forEach(part => mark.append(el('span', 'aik-blk-' + part)));
    const content = el('div', 'aik-launch__content');
    content.append(mark, el('p', 'aik-launch__title', 'Blockly in de Klas'));
    if (caption) content.append(el('p', 'aik-launch__caption', caption));
    const root = el('div', 'aik-launch');
    root.setAttribute('role', 'status'); root.setAttribute('aria-label', (caption || 'Blockly in de Klas') + ' wordt geladen');
    root.append(content);
    const others = [...document.body.children];
    others.forEach(n => { n.inert = true; });
    document.documentElement.classList.add('is-launching');
    document.body.append(root);
    let closed = false, timer;
    const events = ['keydown', 'pointerdown', 'touchstart', 'drop'];
    const close = () => {
      if (closed) return; closed = true; clearTimeout(timer);
      events.forEach(name => document.removeEventListener(name, close, true));
      root.style.pointerEvents = 'none';
      others.forEach(n => { n.inert = false; });
      document.documentElement.classList.remove('is-launching');
      root.classList.add('is-leaving');
      // Timers, not transition events: a background tab must never keep the launch up.
      setTimeout(() => root.remove(), LAUNCH_LEAVE + 40);
    };
    events.forEach(name => document.addEventListener(name, close, true));
    timer = setTimeout(close, LAUNCH_HOLD);
  }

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
    let prev = null, indicator = null, busy = false;
    const measure = button => ({ x: button.offsetLeft, y: button.offsetTop, w: button.offsetWidth, h: button.offsetHeight });
    const paint = p => { indicator.style.width = p.w + 'px'; indicator.style.height = p.h + 'px'; indicator.style.transform = `translate(${p.x}px, ${p.y}px)`; };
    const place = animate => {
      const current = nav.querySelector('.nav-button[aria-current]');
      if (!current) { indicator?.remove(); prev = null; return; }
      busy = true;
      if (!indicator) { indicator = el('span', 'aik-nav-indicator'); indicator.setAttribute('aria-hidden', 'true'); }
      if (!indicator.isConnected) nav.prepend(indicator);
      busy = false;
      const next = measure(current);
      const moved = animate && prev && (prev.x !== next.x || prev.y !== next.y || prev.w !== next.w || prev.h !== next.h);
      indicator.style.transition = 'none';
      if (moved && !document.hidden) {
        paint(prev); void indicator.offsetWidth; indicator.style.transition = '';
        if (reduced()) indicator.animate?.([{ opacity: .45 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
      }
      paint(next);
      if (!moved) { void indicator.offsetWidth; indicator.style.transition = ''; }
      prev = next;
    };
    new MutationObserver(() => { if (!busy) place(true); }).observe(nav, { childList: true });
    let resizeTimer;
    window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => place(false), 80); });
    // The exam layout starts hidden: measure again once it becomes visible.
    const exam = $('exam');
    if (exam) new MutationObserver(() => { if (!exam.hidden) place(false); }).observe(exam, { attributes: true, attributeFilter: ['hidden'] });
  }

  function init() {
    const panel = $('question-panel'), nav = $('question-nav');
    if (panel) watchPanel(panel, nav);
    if (nav) watchNav(nav);
    launch();
  }
  // Run after the apps' own DOMContentLoaded set-up, so the gate title is final.
  let started = false;
  const go = () => { if (!started) { started = true; init(); } };
  if (document.readyState === 'complete') go();
  else { document.addEventListener('DOMContentLoaded', go); window.addEventListener('load', go); }
})();
