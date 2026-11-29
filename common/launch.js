/* Launch screen for every Blockly in de Klas page.
 * Load as a plain (not deferred) script in <head>, after <title> and common/launch.css:
 *   <script src="common/launch.js" data-caption-nl="…" data-caption-en="…"></script>
 * Optional attributes: data-lang="auto" follows ?lang= and the saved site language (platform);
 * without captions the caption is the document title (evaluation pages: test name and version).
 *  - Shown once per tab session (sessionStorage), never in a hidden tab or an embedded frame.
 *  - Any key, pointer press, touch or drop closes it at once. The page behind it is inert meanwhile.
 *  - It never delays data loading or saving: the page keeps parsing and running underneath.
 * © 2026 Robbe Wulgaert · AI in de Klas */
(() => {
  'use strict';
  const HOLD = 1300, LEAVE = 240, SEEN_KEY = 'blockly:launch-seen', LANGUAGE_KEY = 'aiindeklas:index-language';
  const script = document.currentScript;
  const html = document.documentElement;
  const data = (script && script.dataset) || {};

  let embedded = false;
  try { embedded = window.top !== window.self; } catch (error) { embedded = true; }
  if (embedded || document.hidden) return;
  try {
    if (sessionStorage.getItem(SEEN_KEY)) return;
    sessionStorage.setItem(SEEN_KEY, '1');
  } catch (error) { /* storage blocked: show it, it is skippable */ }

  const language = () => {
    if (data.lang === 'auto') {
      try {
        const chosen = new URLSearchParams(location.search).get('lang') || localStorage.getItem(LANGUAGE_KEY);
        if (chosen) return chosen === 'en' ? 'en' : 'nl';
      } catch (error) {}
    }
    return /^en/i.test(html.lang || '') ? 'en' : 'nl';
  };
  const lang = language();
  const fixedCaption = lang === 'en' ? data.captionEn : data.captionNl;
  const loadingText = lang === 'en' ? 'is loading' : 'wordt geladen';
  const projectName = lang === 'en' ? 'Blockly in the Classroom' : 'Blockly in de Klas';

  html.classList.add('aik-launch-pending', 'is-launching');
  const failsafe = setTimeout(() => close(), 4000); // never leave the page covered

  const el = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text) n.textContent = text; return n; };
  const root = el('div', 'aik-launch');
  const mark = el('div', 'aik-launch__mark'); mark.setAttribute('aria-hidden', 'true');
  ['top', 'spine', 'foot', 'a', 'b', 'dot'].forEach(part => mark.append(el('span', 'aik-blk-' + part)));
  const title = el('p', 'aik-launch__title', projectName);
  const caption = el('p', 'aik-launch__caption');
  const setCaption = text => {
    text = (text || '').replace(/\s+/g, ' ').trim();
    caption.textContent = text; caption.hidden = !text;
    root.setAttribute('aria-label', (text || projectName) + ' ' + loadingText);
  };
  setCaption(fixedCaption || document.title);
  const content = el('div', 'aik-launch__content');
  content.append(mark, title, caption);
  root.setAttribute('role', 'status');
  root.append(content);

  const inerted = new Set();
  const makeInert = node => { if (node !== root && node.nodeType === 1 && !node.inert) { node.inert = true; inerted.add(node); } };
  let bodyWatch = null, mounted = false, closed = false, holdTimer = 0;

  function mount() {
    if (mounted || closed || !document.body) return;
    mounted = true;
    document.body.prepend(root);
    [...document.body.children].forEach(makeInert);
    // Content parsed after mounting stays inert until the launch closes.
    bodyWatch = new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(makeInert)));
    bodyWatch.observe(document.body, { childList: true });
    html.classList.remove('aik-launch-pending');
    holdTimer = setTimeout(close, HOLD);
  }

  const events = ['keydown', 'pointerdown', 'touchstart', 'dragenter', 'drop'];
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(holdTimer); clearTimeout(failsafe);
    events.forEach(name => window.removeEventListener(name, close, true));
    document.removeEventListener('visibilitychange', onHidden);
    bodyWatch?.disconnect();
    inerted.forEach(node => { node.inert = false; });
    html.classList.remove('aik-launch-pending', 'is-launching');
    // An autofocus field could not take focus while the page was inert: give it focus now.
    const wanted = document.querySelector('[autofocus]');
    if (wanted && (document.activeElement === document.body || !document.activeElement) && wanted.getClientRects().length) wanted.focus();
    if (!root.isConnected) return;
    root.classList.add('is-leaving');
    // A timer, not transitionend: a background tab must never keep the launch up.
    setTimeout(() => root.remove(), LEAVE + 40);
  }
  function onHidden() { if (document.hidden) { root.remove(); close(); } }
  events.forEach(name => window.addEventListener(name, close, true));
  document.addEventListener('visibilitychange', onHidden);

  if (document.body) mount();
  else {
    const waitBody = new MutationObserver(() => { if (document.body) { waitBody.disconnect(); mount(); } });
    waitBody.observe(html, { childList: true });
  }
  document.addEventListener('DOMContentLoaded', mount);
})();
