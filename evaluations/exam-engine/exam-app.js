/* Generic Blockly exam / practice-exam app. © 2026 Robbe Wulgaert · AI in de Klas · robbewulgaert.be
 * Reads window.EXAM_CONFIG (mode 'exam' or 'practice') and reuses the Maze runtime,
 * the Turtle engine, the Turtle block editor and GridDraw. Answers stay in localStorage.
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const config = window.EXAM_CONFIG;
  const practice = config.mode === 'practice';
  const ROOT = config.root || '../../';
  const MEDIA = ROOT + 'assessment/vendor/blockly/media/';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => Number(n).toLocaleString('nl-BE');
  const filled = v => typeof v === 'string' && v.trim().length > 0;
  const norm = v => String(v ?? '').toLowerCase().replace(/\s+/g, ' ').replace(/[“”"]/g, '"').trim();
  const squash = v => String(v ?? '').replace(/\s+/g, '');

  /* ---------- question list ---------- */
  const questions = [];
  config.parts.forEach(part => part.questions.forEach(q => { q.part = part; q.number = questions.length + 1; questions.push(q); }));
  const byId = Object.fromEntries(questions.map(q => [q.id, q]));
  /* Practice: target figures and solutions are computed from the model code. */
  if (practice) for (const q of questions) {
    if (q.type === 'turtle-code') q.tasks.forEach(t => { if (!t.segments && t.model) t.segments = Chapter2Turtle.run(t.model).segments; });
    if (q.type === 'trace-draw') q.tasks.forEach(t => { if (!t.segments && t.code) t.segments = Chapter2Turtle.run(t.code).segments.map(s => [s.x1, s.y1, s.x2, s.y2]); });
  }
  const prefix = `blockly-exam:${config.id}:${config.version}:${config.revision}:`;

  /* ---------- blank answers ---------- */
  function blankAnswers() {
    const a = {};
    for (const q of questions) {
      switch (q.type) {
        case 'open': q.items.forEach(i => { a[i.id] = ''; }); break;
        case 'mixed': q.items.forEach(i => { a[i.id] = i.kind === 'ordering' ? i.items.map(() => '') : ''; }); break;
        case 'ordering': a[q.id] = q.items.map(() => ''); break;
        case 'ct-table': a[q.id] = q.rows.map(() => ({ order: '', name: '', description: '' })); break;
        case 'checklist': a[q.id] = q.items.map(() => false); break;
        case 'concepts': q.situations.forEach(s => { a[s.id] = { concept: '', why: '' }; }); break;
        case 'translate': a[q.id] = q.rows.map(() => ''); break;
        case 'definitions': a[q.id] = q.terms.map(() => ''); break;
        case 'correction': a[q.id] = q.rows.map(() => ''); break;
        case 'code': a[q.id] = { code: '', extra: '' }; break;
        case 'choice': a[q.id] = ''; break;
        case 'trace-choice': q.tasks.forEach(t => { a[t.id] = { choice: '', count: '', why: '' }; }); break;
        case 'trace-draw': q.tasks.forEach(t => { a[t.id] = { segments: [] }; }); break;
        case 'maze': q.tasks.forEach(t => { a[t.id] = { mode: null, code: '', blocks: null, generated: '', lastRun: '', marks: null }; }); break;
        case 'turtle-code': q.tasks.forEach(t => { a[t.id] = { mode: null, code: '', blocks: null }; }); break;
        default: throw new Error('Onbekend vraagtype ' + q.type);
      }
    }
    return a;
  }

  function answered(q) {
    const a = state.answers;
    switch (q.type) {
      case 'open': return q.items.every(i => filled(a[i.id]));
      case 'mixed': return q.items.every(i => i.kind === 'ordering' ? a[i.id].every(filled) : filled(a[i.id]));
      case 'ordering': return a[q.id].every(filled);
      case 'ct-table': return q.rows.every((r, i) => (r.order || filled(a[q.id][i].order)) && (r.name || filled(a[q.id][i].name)) && (r.description || filled(a[q.id][i].description)));
      case 'checklist': return a[q.id].some(Boolean);
      case 'concepts': return q.situations.every(s => filled(a[s.id].concept) && filled(a[s.id].why));
      case 'translate': case 'definitions': case 'correction': return a[q.id].every(filled);
      case 'code': return filled(a[q.id].code) && (!q.extra || filled(a[q.id].extra));
      case 'choice': return filled(a[q.id]);
      case 'trace-choice': return q.tasks.every(t => filled(a[t.id].choice) && filled(a[t.id].count) && (!t.why || filled(a[t.id].why)));
      case 'trace-draw': return q.tasks.every(t => a[t.id].segments.length > 0);
      case 'maze': return q.tasks.filter(t => !t.bonus).every(t => mazeSource(t.id).trim().length > 0);
      case 'turtle-code': return q.tasks.every(t => turtleFilled(t.id));
      default: return false;
    }
  }
  const mazeSource = id => { const a = state.answers[id]; return a.mode === 'code' ? a.code : a.mode === 'blocks' ? (a.generated || '') : ''; };
  const turtleFilled = id => { const a = state.answers[id]; return a.mode === 'code' ? filled(a.code) : a.mode === 'blocks' ? Boolean(a.blocks) : false; };

  /* ---------- state & persistence ---------- */
  let state = null, current = questions[0].id, saveTimer, clock;
  const activeTab = {}, mounted = [];
  let markTool = 'action';

  function fresh(identity) {
    return { schemaVersion: 1, examId: config.id, version: config.version, revision: config.revision,
      attemptId: crypto.randomUUID(), identity, startedAt: new Date().toISOString(), answers: blankAnswers(), feedbackSeen: {}, lastExport: null };
  }
  function validSaved(saved, identity) {
    if (!saved || saved.examId !== config.id || saved.revision !== config.revision || !saved.answers) return false;
    if (identity && JSON.stringify(saved.identity) !== JSON.stringify(identity)) return false;
    const blank = blankAnswers();
    return Object.keys(blank).every(k => Object.hasOwn(saved.answers, k));
  }
  function persist() {
    if (!state) return;
    clearTimeout(saveTimer);
    try {
      localStorage.setItem(prefix + state.attemptId, JSON.stringify(state));
      localStorage.setItem(prefix + 'active', state.attemptId);
      $('save-status').textContent = 'Opgeslagen op dit toestel'; $('save-status').classList.remove('failed');
    } catch (e) { $('save-status').textContent = 'Opslaan mislukt · download je PDF'; $('save-status').classList.add('failed'); }
  }
  function changed() {
    if (!state) return;
    state.lastExport = null;
    $('save-status').textContent = 'Bezig met opslaan…';
    clearTimeout(saveTimer); saveTimer = setTimeout(persist, 250);
    updateNav();
  }
  function setPath(path, value) {
    const keys = path.split('.');
    let obj = state.answers;
    for (let i = 0; i < keys.length - 1; i++) obj = obj[/^\d+$/.test(keys[i]) ? Number(keys[i]) : keys[i]];
    const last = keys[keys.length - 1];
    obj[/^\d+$/.test(last) ? Number(last) : last] = value;
  }

  /* ---------- shared HTML ---------- */
  const textarea = (path, value, label, { rows = 3, code = false, hideLabel = false } = {}) =>
    `<label class="${hideLabel ? 'sr-only-label' : ''}"><span class="${hideLabel ? 'sr-only' : ''}">${esc(label)}</span><textarea data-a="${path}" rows="${rows}" class="${code ? 'code-input' : ''}" spellcheck="${code ? 'false' : 'true'}" maxlength="20000">${esc(value)}</textarea></label>`;
  const codeBlock = code => `<pre class="reference-code">${esc(code)}</pre>`;
  function algorithmHtml(items) {
    return items.map(item => typeof item === 'string' ? `<div class="action-block">${esc(item)}</div>`
      : `<div class="repeat-block">herhaal ${item.repeat} keer<div class="repeat-body">${algorithmHtml(item.body)}</div></div>`).join('');
  }
  function heading(q) {
    return `<div class="question-heading"><div><span class="eyebrow">${esc(q.part.title.toUpperCase())} · VRAAG ${q.number} VAN ${questions.length}</span><h1>${q.number}. ${esc(q.title)}</h1></div><span class="points">${fmt(q.points)} ${q.points === 1 ? 'punt' : 'punten'}</span></div>`
      + (q.prompt ? `<p class="instructions">${esc(q.prompt)}</p>` : '')
      + (q.note ? `<p class="callout">${esc(q.note)}</p>` : '')
      + (q.scoring ? `<p class="scoring-note">${esc(q.scoring)}</p>` : '');
  }
  function footer(q) {
    const i = questions.indexOf(q), next = questions[i + 1];
    const check = practice ? `<button type="button" data-check="${q.id}">Controleer &amp; bekijk modelantwoord</button>` : '';
    return `<div id="feedback-${q.id}" class="feedback-panel" hidden></div><div class="question-footer">${i ? `<button type="button" data-go="${questions[i - 1].id}">← Vorige vraag</button>` : '<span></span>'}${check}<button type="button" class="primary" data-go="${next ? next.id : 'review'}">${next ? 'Volgende vraag →' : 'Overzicht' + (practice ? '' : ' & PDF') + ' →'}</button></div>`;
  }
  function tabs(q, labelOf) {
    const idx = activeTab[q.id] || 0;
    return `<div class="maze-tabs" role="group" aria-label="Deelvragen">${q.tasks.map((t, i) => `<button type="button" data-tab="${q.id}:${i}" aria-pressed="${i === idx}"><span>${esc(t.label)} · ${t.bonus ? '+' + fmt(t.points) + ' bonus' : fmt(t.points) + ' ptn'}</span><span class="maze-state">${labelOf(t)}</span></button>`).join('')}</div>`;
  }
  const modePicker = (id, mode, note) => `<fieldset class="mode-picker"><legend>Hoe los je dit op?</legend>
    <label><input type="radio" name="mode-${id}" data-mode="${id}" value="code" ${mode === 'code' ? 'checked' : ''}> JavaScript</label>
    <label><input type="radio" name="mode-${id}" data-mode="${id}" value="blocks" ${mode === 'blocks' ? 'checked' : ''}> Blokken <small>(max. de helft van de punten)</small></label></fieldset>${note ? `<p class="field-note">${esc(note)}</p>` : ''}`;

  /* ---------- renderers ---------- */
  const R = {};
  R.open = q => {
    const image = q.illustration;
    const illustration = image ? `<img class="question-illustration" src="${esc(ROOT + image.src)}" alt="${esc(image.alt)}" width="${esc(image.width)}" height="${esc(image.height)}">` : '';
    return `<section class="card">${illustration}${q.code ? codeBlock(q.code) : ''}${q.items.map(i => textarea(i.id, state.answers[i.id], `${i.label} (${fmt(i.points)} ${i.points === 1 ? 'punt' : 'punten'})`, { rows: i.lines + 1 })).join('')}</section>`;
  };
  R.mixed = q => `<section class="card">${q.items.map(i => i.kind === 'ordering'
    ? `<h2 class="sub">${esc(i.label)} <small>(${fmt(i.points)} punt)</small></h2>${orderingTable(i.id, i.items, state.answers[i.id])}`
    : textarea(i.id, state.answers[i.id], `${i.label} (${fmt(i.points)} punt)`, { rows: (i.lines || 2) + 1 })).join('')}</section>`;
  R.ordering = q => `<section class="card">${orderingTable(q.id, q.items, state.answers[q.id])}</section>`;
  function orderingTable(id, items, values) {
    const n = items.length;
    return `<table class="answer-table"><thead><tr><th scope="col">Nr.</th><th scope="col">Stap</th></tr></thead><tbody>${items.map((s, i) => `<tr><td><select data-a="${id}.${i}" aria-label="Nummer voor: ${esc(s)}"><option value="">–</option>${Array.from({ length: n }, (_, k) => `<option ${values[i] === String(k + 1) ? 'selected' : ''}>${k + 1}</option>`).join('')}</select></td><td>${esc(s)}</td></tr>`).join('')}</tbody></table>`;
  }
  R['ct-table'] = q => {
    const a = state.answers[q.id];
    return `<section class="card ct-scroll"><table class="answer-table ct-table"><thead><tr><th>Volgorde</th><th>Naam</th><th>Korte uitleg</th></tr></thead><tbody>${q.rows.map((r, i) => `<tr>
      <td>${r.order ? `<span class="given">${r.order}</span>` : `<select data-a="${q.id}.${i}.order" aria-label="Volgorde rij ${i + 1}"><option value="">–</option>${[1, 2, 3, 4, 5].map(n => `<option ${a[i].order === String(n) ? 'selected' : ''}>${n}</option>`).join('')}</select>`}</td>
      <td>${r.name ? `<span class="given">${esc(r.name)}</span>` : textarea(`${q.id}.${i}.name`, a[i].name, `Naam rij ${i + 1}`, { rows: 1, hideLabel: true })}</td>
      <td>${r.description ? `<span class="given">${esc(r.description)}</span>` : textarea(`${q.id}.${i}.description`, a[i].description, `Uitleg rij ${i + 1}`, { rows: 2, hideLabel: true })}</td></tr>`).join('')}</tbody></table></section>`;
  };
  R.checklist = q => `<section class="card"><div class="check-list">${q.items.map((it, i) => `<label class="checkbox-label"><input type="checkbox" data-a="${q.id}.${i}" ${state.answers[q.id][i] ? 'checked' : ''}> ${esc(it.text)}</label>`).join('')}</div></section>`;
  R.concepts = q => `<p class="callout">Kies uit: <strong>${q.options.map(esc).join(' · ')}</strong></p>` + q.situations.map(s => {
    const a = state.answers[s.id];
    return `<section class="card situation"><h2 class="sub">${esc(s.label)} <small>(${fmt(s.points)} ${s.points === 1 ? 'punt' : 'punten'})</small></h2><blockquote>${s.text.map(esc).join('<br>')}</blockquote>
      <label>Programmeerconcept<select data-a="${s.id}.concept"><option value="">Kies…</option>${q.options.map(o => `<option ${a.concept === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>
      ${textarea(s.id + '.why', a.why, 'Leg uit waarom in een verzorgde volzin', { rows: 3 })}</section>`;
  }).join('');
  R.translate = q => `<section class="card"><table class="answer-table"><thead><tr><th>JavaScript</th><th>Nederlands</th></tr></thead><tbody>${q.rows.map((r, i) => {
    const input = `<input data-a="${q.id}.${i}" value="${esc(state.answers[q.id][i])}" aria-label="Vertaling rij ${i + 1}" ${r.given === 'nl' ? 'class="code-input" spellcheck="false"' : ''}>`;
    return `<tr><td>${r.given === 'js' ? `<code>${esc(r.js)}</code>` : input}</td><td>${r.given === 'nl' ? esc(r.nl) : input}</td></tr>`;
  }).join('')}</tbody></table></section>`;
  R.definitions = q => `<section class="card">${q.terms.map((t, i) => textarea(`${q.id}.${i}`, state.answers[q.id][i], t.term, { rows: 3 })).join('')}</section>`;
  R.correction = q => `<section class="card"><table class="answer-table"><thead><tr><th>Fout</th><th>Correcte versie</th></tr></thead><tbody>${q.rows.map((r, i) => `<tr><td><pre>${esc(r.wrong)}</pre></td><td><textarea data-a="${q.id}.${i}" rows="${r.wrong.split('\n').length + 1}" class="code-input" spellcheck="false" aria-label="Verbetering fragment ${i + 1}">${esc(state.answers[q.id][i])}</textarea></td></tr>`).join('')}</tbody></table></section>`;
  R.code = q => `<section class="card">${textarea(q.id + '.code', state.answers[q.id].code, 'Jouw code', { rows: 7, code: true })}${q.extra ? textarea(q.id + '.extra', state.answers[q.id].extra, `${q.extra.label} (${fmt(q.extra.points)} punt)`, { rows: 1 }) : ''}</section>`;
  R.choice = q => `<section class="card"><fieldset class="choice-list"><legend class="sr-only">${esc(q.title)}</legend>${q.options.map((o, i) => `<label class="checkbox-label"><input type="radio" name="c-${q.id}" data-a="${q.id}" value="${i}" ${state.answers[q.id] === String(i) ? 'checked' : ''}> ${esc(o)}</label>`).join('')}</fieldset>${q.code ? codeBlock(q.code) : ''}</section>`;
  R['trace-choice'] = q => q.tasks.map(t => {
    const a = state.answers[t.id];
    return `<section class="card"><h2 class="sub">${esc(t.label)} <small>(${fmt(t.points)} ${t.points === 1 ? 'punt' : 'punten'})</small></h2><div class="trace-layout"><div class="algorithm">${t.blocks ? algorithmHtml(t.blocks) : codeBlock(t.code)}</div>
      <div><fieldset><legend>Kies de passende figuur</legend><div class="figure-options">${t.options.map(o => `<label class="figure-option"><input type="radio" name="tc-${t.id}" data-a="${t.id}.choice" value="${o.id}" ${a.choice === o.id ? 'checked' : ''}><span>Optie ${o.id}</span><canvas data-figure="${t.id}:${o.id}" width="360" height="250" role="img" aria-label="Optie ${o.id}"></canvas></label>`).join('')}</div></fieldset>
      <label>${esc(t.countPrompt || 'Hoeveel lijnstukken worden er getekend?')}<input data-a="${t.id}.count" inputmode="numeric" value="${esc(a.count)}" maxlength="10"></label>
      ${t.why ? textarea(t.id + '.why', a.why || '', `${t.why.prompt} (${fmt(t.why.points)} ${t.why.points === 1 ? 'punt' : 'punten'})`, { rows: 3 }) : ''}</div></div></section>`;
  }).join('');
  R['trace-draw'] = q => {
    const idx = activeTab[q.id] || 0, t = q.tasks[idx];
    const w = t.grid.xmax - t.grid.xmin, h = t.grid.ymax - t.grid.ymin;
    const cw = 560, ch = Math.round(Math.min(620, Math.max(260, cw * h / w)));
    return tabs(q, x => state.answers[x.id].segments.length ? `${state.answers[x.id].segments.length} lijnen getekend` : 'Nog niet getekend')
      + `<section class="card"><h2 class="sub">${esc(t.label)} <small>(${fmt(t.points)} punten)</small></h2><div class="trace-layout">
        <div><h3>Algoritme</h3><div class="algorithm">${t.show === 'blocks' ? algorithmHtml(t.blocks) : codeBlock(t.code)}</div></div>
        <div><h3>Jouw tekening</h3><p class="field-note">Klik op een roosterpunt om te starten en klik daarna op het volgende punt: zo teken je een lijn. Je pen blijft op het laatste punt staan. Kies <strong>Pen omhoog</strong> om ergens anders verder te tekenen. Met het toetsenbord: pijltjes en Enter.</p>
        <canvas id="draw-${t.id}" class="draw-canvas" width="${cw}" height="${ch}" tabindex="0" role="img" aria-label="Rooster om de figuur van ${esc(t.label)} te tekenen. Elk hokje is 50 pixels."></canvas>
        <div class="button-row"><button type="button" data-draw="penUp">Pen omhoog</button><button type="button" data-draw="undo">↶ Ongedaan maken</button><button type="button" data-draw="clear">Wis alles</button></div></div></div></section>`;
  };
  R.maze = q => {
    const idx = activeTab[q.id] || 0, t = q.tasks[idx], a = state.answers[t.id];
    const editor = a.mode === 'code' ? `<label for="code-${t.id}">Jouw JavaScript</label><textarea id="code-${t.id}" class="code-editor" data-a="${t.id}.code" spellcheck="false" maxlength="20000">${esc(a.code)}</textarea>`
      : a.mode === 'blocks' ? `<div id="host-${t.id}" class="blockly-host" role="group" aria-label="Blokkeneditor ${esc(t.label)}"></div>` : '<p class="field-note">Kies eerst blokken of JavaScript.</p>';
    return tabs(q, x => mazeSource(x.id).trim() ? (state.answers[x.id].lastRun === 'reached' ? 'Doel bereikt bij laatste test' : 'Ingevuld') : 'Nog leeg')
      + `<section class="card"><h2 class="sub">${esc(t.label)} <small>(${t.bonus ? '+' + fmt(t.points) + ' bonuspunt' : fmt(t.points) + ' punten'})</small></h2>
      ${t.requirements.length ? `<ul class="requirements">${t.requirements.map(r => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}${modePicker(t.id, a.mode)}
      <div class="editor-layout"><div class="editor-card">${editor}
        ${a.mode ? `<div class="button-row"><button type="button" class="primary" data-run="${t.id}">▶ Voer uit</button><button type="button" data-reset="${t.id}">↺ Terug naar start</button></div>` : ''}
        <p id="status-${t.id}" class="runtime-status" role="status" aria-live="polite"></p></div>
        <div><canvas id="maze-${t.id}" class="maze-canvas" width="420" height="420" role="img" aria-label="Doolhof ${esc(t.label)}"></canvas><div id="offscreen-${t.id}" class="offscreen-host" aria-hidden="true"></div></div></div>
      ${t.marking ? markingHtml(t) : ''}</section>`;
  };
  const MAZE_CALL = /\b(moveForward|turnLeft|turnRight|isPathAhead|isPathForward|isPathLeft|isPathRight|notDone)\s*\(\s*\)/g;
  function markingHtml(t) {
    const src = mazeSource(t.id);
    if (!src.trim()) return `<div class="marking"><h3>Markeer acties en voorwaarden</h3><p class="field-note">Schrijf eerst je oplossing. Daarna markeer je hier de acties (geel) en voorwaarden (groen).</p></div>`;
    const marks = currentMarks(t.id);
    let html = '', last = 0, i = 0;
    for (const m of src.matchAll(MAZE_CALL)) {
      html += esc(src.slice(last, m.index));
      const kind = marks[i];
      html += `<button type="button" class="mark-token ${kind ? 'mark-' + kind : ''}" data-mark="${t.id}:${i}" aria-label="${esc(m[0])}${kind === 'action' ? ', gemarkeerd als actie' : kind === 'condition' ? ', gemarkeerd als voorwaarde' : ''}">${esc(m[0])}</button>`;
      last = m.index + m[0].length; i++;
    }
    html += esc(src.slice(last));
    return `<div class="marking"><h3>Markeer acties en voorwaarden</h3><p class="field-note">Kies een kleur en klik daarna op een commando in je code. Klik opnieuw om de markering te wissen.</p>
      <div class="mark-tools"><button type="button" data-tool="action" aria-pressed="${markTool === 'action'}">Geel · Actie</button><button type="button" data-tool="condition" aria-pressed="${markTool === 'condition'}">Groen · Voorwaarde</button></div>
      <pre class="marked-preview">${html}</pre></div>`;
  }
  function currentMarks(id) {
    const a = state.answers[id], src = mazeSource(id);
    if (!a.marks || a.marks.source !== src) return {};
    return a.marks.items;
  }
  R['turtle-code'] = q => {
    const idx = activeTab[q.id] || 0, t = q.tasks[idx], a = state.answers[t.id];
    const editor = a.mode === 'code' ? `<label for="code-${t.id}">Jouw JavaScript</label><textarea id="code-${t.id}" class="code-editor turtle-code" data-a="${t.id}.code" spellcheck="false" maxlength="20000">${esc(a.code)}</textarea>`
      : a.mode === 'blocks' ? `<div id="host-${t.id}" class="blockly-host turtle-blocks" role="group" aria-label="Blokkeneditor ${esc(t.label)}"></div><p class="field-note">De bloklus telt tot en met de eindwaarde.</p>` : '<p class="field-note">Kies eerst blokken of JavaScript.</p>';
    return tabs(q, x => turtleFilled(x.id) ? 'Ingevuld' : 'Nog leeg')
      + `<section class="card"><h2 class="sub">${esc(t.label)} <small>(${fmt(t.points)} punten)</small></h2><ul class="requirements">${t.specs.map(s => `<li>${esc(s)}</li>`).join('')}</ul>
      <div class="turtle-grid"><div><h3>Doelfiguur</h3><canvas id="target-${t.id}" class="turtle-canvas" width="520" height="340" role="img" aria-label="Doelfiguur ${esc(t.label)}"></canvas></div>
      <div><h3>Jouw tekening</h3><canvas id="output-${t.id}" class="turtle-canvas" width="520" height="340" role="img" aria-label="Uitvoer van jouw programma"></canvas></div></div>
      ${modePicker(t.id, a.mode)}${editor}
      ${a.mode ? `<div class="button-row"><button type="button" class="primary" data-turtle-run="${t.id}">▶ Voer uit</button><button type="button" data-turtle-finish="${t.id}" hidden>Toon meteen de volledige tekening</button></div>` : ''}<p id="status-${t.id}" class="runtime-status" role="status" aria-live="polite"></p></section>`;
  };

  /* ---------- mounting interactive parts ---------- */
  function disposeAll() { while (mounted.length) { try { mounted.pop()(); } catch (e) { console.error(e); } } }
  const live = {};
  function mountQuestion(q) {
    if (q.type === 'trace-choice') q.tasks.forEach(t => t.options.forEach(o => {
      const c = document.querySelector(`[data-figure="${t.id}:${o.id}"]`);
      Chapter2Turtle.draw(c, o.figure || Chapter2Turtle.run(o.code), { cursor: false });
    }));
    if (q.type === 'trace-draw') {
      const t = q.tasks[activeTab[q.id] || 0];
      const tool = GridDraw.mount($('draw-' + t.id), { bounds: t.grid, segments: state.answers[t.id].segments, readOnly: false, onChange: segs => { state.answers[t.id].segments = segs; changed(); } });
      live.draw = tool; mounted.push(() => { tool.dispose(); live.draw = null; });
    }
    if (q.type === 'maze') mountMaze(q.tasks[activeTab[q.id] || 0]);
    if (q.type === 'turtle-code') mountTurtle(q.tasks[activeTab[q.id] || 0]);
  }
  function mountMaze(t) {
    const a = state.answers[t.id];
    const host = a.mode === 'blocks' ? $('host-' + t.id) : $('offscreen-' + t.id);
    const runtime = new window.AssessmentMaze({ blocklyElement: host, canvas: $('maze-' + t.id), statusElement: $('status-' + t.id),
      onChange(captured) { if (a.mode !== 'blocks') return; a.blocks = captured.workspace; a.generated = captured.code; changed(); refreshMarking(t); },
      onResult(result) { a.lastRun = result.status; persist(); } });
    runtime.mount({ ...t.maze, mode: a.mode === 'blocks' ? 'blocks' : 'code', workspace: a.mode === 'blocks' ? a.blocks : null, media: MEDIA });
    live.maze = runtime; mounted.push(() => { runtime.dispose(); live.maze = null; });
  }
  function refreshTabs(q) {
    const box = document.querySelector('.maze-tabs'); if (!box) return;
    const labels = { maze: x => mazeSource(x.id).trim() ? (state.answers[x.id].lastRun === 'reached' ? 'Doel bereikt bij laatste test' : 'Ingevuld') : 'Nog leeg',
      'turtle-code': x => turtleFilled(x.id) ? 'Ingevuld' : 'Nog leeg' }[q.type];
    if (labels) box.querySelectorAll('.maze-state').forEach((el, i) => { el.textContent = labels(q.tasks[i]); });
  }
  function refreshMarking(t) {
    if (!t.marking) return;
    const box = document.querySelector('.marking');
    if (box) box.outerHTML = markingHtml(t);
  }
  function turtleResult(id) {
    const a = state.answers[id];
    if (a.mode === 'blocks') return a.blocks ? Chapter2Blocks.run(a.blocks) : null;
    if (a.mode === 'code' && filled(a.code)) return Chapter2Turtle.run(a.code);
    return null;
  }
  function mountTurtle(t) {
    const a = state.answers[t.id];
    Chapter2Turtle.draw($('target-' + t.id), { segments: t.segments || [] }, { cursor: false });
    Chapter2Turtle.draw($('output-' + t.id), { segments: [], turtle: { x: 0, y: 0, heading: 90 } });
    if (a.mode === 'blocks') {
      try {
        const editor = Chapter2Blocks.mount($('host-' + t.id), { workspace: a.blocks, media: MEDIA, onChange: ws => { a.blocks = ws; changed(); } });
        mounted.push(() => editor.dispose());
      } catch (e) { $('host-' + t.id).textContent = 'De blokkeneditor kon niet openen: ' + e.message; }
    }
  }
  function runTurtle(id) {
    const result = turtleResult(id), status = $('status-' + id), canvas = $('output-' + id);
    if (!result) { status.textContent = 'Er is nog geen programma om uit te voeren.'; return; }
    status.textContent = 'Turtle tekent…';
    const finishButton = document.querySelector(`[data-turtle-finish="${id}"]`);
    if (finishButton) finishButton.hidden = false;
    const cancel = Chapter2Turtle.play(canvas, result, { onComplete() {
      if (finishButton) finishButton.hidden = true;
      status.textContent = result.status === 'ok' ? `Klaar · ${result.segments.length} lijnstukken getekend. Vergelijk met de doelfiguur.` : `Controleer je programma: ${result.message}`;
    } });
    live.turtle = { cancel, finish() { cancel(); Chapter2Turtle.draw(canvas, result); if (finishButton) finishButton.hidden = true;
      status.textContent = result.status === 'ok' ? `Klaar · ${result.segments.length} lijnstukken getekend. Vergelijk met de doelfiguur.` : `Controleer je programma: ${result.message}`; } };
    mounted.push(cancel);
  }

  /* ---------- practice feedback ---------- */
  const ok = (good, text) => `<li class="${good ? 'fb-good' : 'fb-bad'}">${good ? '✓' : '✗'} ${text}</li>`;
  const model = (label, text, code = false) => `<div class="fb-model"><strong>${esc(label)}</strong>${code ? codeBlock(text) : `<p>${esc(text)}</p>`}</div>`;
  function sameDrawing(a, b) { const A = GridDraw.units(a), B = GridDraw.units(b); return A.size === B.size && [...A].every(k => B.has(k)); }
  const openTasks = q => ['maze', 'turtle-code', 'trace-draw'].includes(q.type) ? [q.tasks[activeTab[q.id] || 0]] : q.tasks;
  function feedbackHtml(q) {
    const a = state.answers, list = [], models = [];
    switch (q.type) {
      case 'open': q.items.forEach(i => models.push(model(i.label, i.model))); break;
      case 'mixed': q.items.forEach(i => {
        if (i.kind === 'ordering') { const good = i.answer.every((n, k) => a[i.id][k] === String(n)); list.push(ok(good, good ? 'De volgorde klopt.' : 'De volgorde klopt nog niet.')); models.push(model('Juiste volgorde', i.answer.map((n, k) => ({ n, s: i.items[k] })).sort((x, y) => x.n - y.n).map(x => `${x.n}. ${x.s}`).join('\n'))); }
        else models.push(model(i.label, i.model));
      }); break;
      case 'ordering': { const good = q.answer.every((n, k) => a[q.id][k] === String(n)); list.push(ok(good, good ? 'De volgorde klopt.' : 'De volgorde klopt nog niet.')); models.push(model('Juiste volgorde', q.answer.map((n, k) => ({ n, s: q.items[k] })).sort((x, y) => x.n - y.n).map(x => `${x.n}. ${x.s}`).join('\n'))); break; }
      case 'ct-table': q.rows.forEach((r, i) => {
        const exp = { ...r, ...r.answer };
        if (!r.order) list.push(ok(a[q.id][i].order === String(exp.order), `Rij ${i + 1}: volgorde ${a[q.id][i].order || '–'} (juist: ${exp.order})`));
        if (!r.name) list.push(ok(norm(a[q.id][i].name).includes(norm(exp.name).split(' ')[0]), `Rij ${i + 1}: naam is ${exp.name}`));
        if (!r.description) models.push(model(`Uitleg bij ${exp.name}`, exp.description));
      }); break;
      case 'checklist': q.items.forEach((it, i) => list.push(ok(Boolean(a[q.id][i]) === it.correct, `${it.text}: ${it.correct ? 'belangrijk' : 'niet belangrijk'}`))); break;
      case 'concepts': q.situations.forEach(s => { list.push(ok(a[s.id].concept === s.answer, `${s.label}: ${s.answer}`)); models.push(model(`Uitleg ${s.label}`, s.model)); }); break;
      case 'translate': q.rows.forEach((r, i) => { const exp = r.given === 'js' ? r.nl : r.js; const good = r.given === 'nl' ? squash(a[q.id][i]).replace(/;$/, '') === squash(exp).replace(/;$/, '') : norm(exp).includes(norm(a[q.id][i])) && filled(a[q.id][i]); list.push(ok(good, `${r.given === 'js' ? r.js : r.nl} → ${exp}`)); }); break;
      case 'definitions': q.terms.forEach(t => models.push(model(t.term, t.model))); break;
      case 'correction': q.rows.forEach((r, i) => { list.push(ok(squash(a[q.id][i]) === squash(r.model), `Fragment ${i + 1}`)); models.push(model(`Fragment ${i + 1}`, r.model, true)); }); break;
      case 'code': {
        const mine = Chapter2Turtle.run(a[q.id].code), want = Chapter2Turtle.run(q.model);
        if (mine.status !== 'ok') list.push(ok(false, 'Je code geeft een fout: ' + esc(mine.message)));
        else {
          const loop = (r, k) => r.loops[k] ? `${r.loops[k].start}|${r.loops[k].iterations}` : '';
          const loopsOk = want.loops.every((_, k) => loop(mine, k) === loop(want, k));
          list.push(ok(loopsOk, loopsOk ? 'Je lus start bij de juiste waarde en herhaalt het juiste aantal keer.' : 'Controleer het startgetal en de eindgrens van je lus.'));
          if (want.segments.length) list.push(ok(sameDrawing(mine.segments, want.segments), sameDrawing(mine.segments, want.segments) ? 'Je code tekent de juiste figuur.' : 'Je code tekent een andere figuur.'));
        }
        models.push(model('Modeloplossing', q.model, true)); if (q.extra) models.push(model(q.extra.label, q.extra.model)); break;
      }
      case 'choice': list.push(ok(a[q.id] === String(q.answer), `Juist antwoord: ${q.options[q.answer]}`)); if (q.model) models.push(model('Uitleg', q.model)); break;
      case 'trace-choice': q.tasks.forEach(t => { list.push(ok(a[t.id].choice === t.answer.choice, `${t.label}: optie ${t.answer.choice}`)); list.push(ok(a[t.id].count.trim() === String(t.answer.count), `${t.label}: ${t.answer.count} lijnstukken`)); if (t.why?.model) models.push(model(`${t.label}: uitleg`, t.why.model)); }); break;
      case 'trace-draw': openTasks(q).forEach(t => {
        const good = sameDrawing(a[t.id].segments, t.segments);
        list.push(ok(good, `${t.label}: ${good ? 'je tekening klopt helemaal.' : 'je tekening verschilt nog van de juiste figuur (in het groen).'}`));
        models.push(`<div class="fb-model"><strong>${esc(t.label)} · juiste figuur in het groen</strong><canvas data-solution="${t.id}" width="460" height="${Math.round(Math.min(520, 460 * (t.grid.ymax - t.grid.ymin) / (t.grid.xmax - t.grid.xmin)))}"></canvas></div>`);
      }); break;
      case 'maze': openTasks(q).forEach(t => {
        const src = mazeSource(t.id), checks = t.checks || [];
        list.push(ok(state.answers[t.id].lastRun === 'reached', `${t.label}: ${state.answers[t.id].lastRun === 'reached' ? 'Pegman bereikte het doel bij je laatste test.' : 'test je programma tot Pegman het doel bereikt.'}`));
        checks.forEach(c => list.push(ok(new RegExp('\\b' + c + '\\b').test(src), `${t.label}: gebruikt <code>${c}</code>`)));
        if (t.marking) { const marks = currentMarks(t.id); const calls = [...src.matchAll(MAZE_CALL)]; const good = calls.length > 0 && calls.every((m, k) => marks[k] === (/^(is|not)/.test(m[1]) ? 'condition' : 'action')); list.push(ok(good, `${t.label}: alle acties geel en alle voorwaarden groen gemarkeerd`)); }
        models.push(model(`Modeloplossing ${t.label}`, t.model, true));
      }); break;
      case 'turtle-code': openTasks(q).forEach(t => {
        const r = turtleResult(t.id), good = r && r.status === 'ok' && sameDrawing(r.segments, t.segments);
        list.push(ok(good, `${t.label}: ${!r ? 'nog geen programma' : r.status !== 'ok' ? 'fout: ' + esc(r.message) : good ? 'je tekening komt overeen met de doelfiguur.' : 'je tekening verschilt nog van de doelfiguur.'}`));
        if (t.colour && r && r.status === 'ok') list.push(ok(r.segments.every(s => s.color === t.colour.toLowerCase()), `${t.label}: kleurcode ${t.colour}`));
        models.push(model(`Modeloplossing ${t.label}`, t.model, true));
      }); break;
    }
    return `<h2>Feedback</h2>${list.length ? `<ul class="fb-list">${list.join('')}</ul>` : ''}${q.tip ? `<p class="callout mint">${esc(q.tip)}</p>` : ''}${models.join('')}<p class="field-note">Elke open vraag wordt nagelezen door de leerkracht.</p>`;
  }
  function showFeedback(q) {
    const panel = $('feedback-' + q.id);
    panel.innerHTML = feedbackHtml(q); panel.hidden = false;
    panel.querySelectorAll('[data-solution]').forEach(c => { const t = q.tasks.find(x => x.id === c.dataset.solution); GridDraw.render(c, t.grid, state.answers[t.id].segments, { solution: t.segments }); });
    state.feedbackSeen[q.id] = true; persist(); updateNav();
    panel.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  /* ---------- navigation & pages ---------- */
  function updateNav() {
    if (!state) return;
    $('question-nav').innerHTML = questions.map(q => `<button type="button" class="nav-button" data-go="${q.id}" ${current === q.id ? 'aria-current="step"' : ''}><span class="nav-number">${q.number}</span><span>${esc(q.title)}</span>${answered(q) ? '<span class="done" aria-label="Ingevuld">✓</span>' : ''}</button>`).join('');
    $('progress-label').textContent = `${questions.filter(answered).length} / ${questions.length} vragen ingevuld`;
  }
  function render(id, focus = true) {
    persist(); disposeAll(); current = id;
    if (id === 'review') { renderReview(); return finish(focus); }
    const q = byId[id];
    $('question-panel').innerHTML = heading(q) + R[q.type](q) + footer(q);
    mountQuestion(q);
    if (practice && state.feedbackSeen[q.id] && q.type !== 'maze' && q.type !== 'turtle-code' && q.type !== 'trace-draw') { /* keep panel closed until asked again */ }
    finish(focus);
  }
  function finish(focus) {
    updateNav();
    if (focus) { $('question-panel').focus({ preventScroll: true }); window.scrollTo({ top: 0, behavior: 'instant' }); }
  }
  function renderReview() {
    const missing = questions.filter(q => !answered(q));
    $('question-panel').innerHTML = `<div class="question-heading"><div><span class="eyebrow">${practice ? 'OVERZICHT' : 'OVERZICHT & INDIENEN'}</span><h1>Controleer je antwoorden</h1></div><span class="points">${fmt(config.totalPoints)} punten</span></div>
      ${missing.length ? `<p class="error">Nog niet volledig ingevuld: vraag ${missing.map(q => q.number).join(', ')}.</p>` : '<p>Alle vragen zijn ingevuld.</p>'}
      <div class="review-list">${questions.map(q => `<div class="review-row"><div><strong>${q.number}. ${esc(q.title)}</strong><p>${answered(q) ? 'Ingevuld' : 'Nog niet volledig'} · ${fmt(q.points)} punten${practice && state.feedbackSeen[q.id] ? ' · feedback bekeken' : ''}</p></div><button type="button" data-go="${q.id}">Bekijk</button></div>`).join('')}</div>
      <section class="card"><h2>${practice ? 'Bewaar je oefenexamen' : 'Download je volledige examen'}</h2><p>${practice ? 'Je antwoorden blijven op dit toestel bewaard. Je kan ook een PDF downloaden om je antwoorden te bewaren of aan je leerkracht te tonen.' : 'De PDF bevat alle vragen en antwoorden. Downloaden is nog geen indiening: dien de PDF in via Smartschool.'}</p>
      <button type="button" class="primary" id="export-pdf">Download PDF</button><p id="export-error" class="error" role="alert"></p><div id="completion" hidden></div></section>`;
  }
  async function exportPdf() {
    const button = $('export-pdf'); button.disabled = true; button.textContent = 'PDF wordt gemaakt…'; $('export-error').textContent = '';
    try {
      persist();
      const result = await window.ExamPDF.create(config, JSON.parse(JSON.stringify(state)), { questions, mazeSource, currentMarks, turtleResult: id => turtleResult(id) });
      const url = URL.createObjectURL(result.blob), link = Object.assign(document.createElement('a'), { href: url, download: result.filename });
      document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
      state.lastExport = { filename: result.filename, at: new Date().toISOString() }; persist();
      $('completion').hidden = false;
      $('completion').innerHTML = `<p><strong>Download gestart:</strong> ${esc(result.filename)}</p>` + (practice ? '' : `<p>Controleer het bestand in je downloadmap en dien het in via Smartschool.</p><a class="smartschool-link" href="${esc(config.smartschoolUrl)}" target="_blank" rel="noopener">Open Smartschool ↗</a>`)
        + (config.seb ? `<p><strong>${practice ? 'Klaar met oefenen?' : 'Ingediend?'}</strong> Sluit Safe Exam Browser met het afsluitwachtwoord van je leerkracht. Vul dat wachtwoord in het afsluitvenster van SEB in.</p>` : '');
    } catch (e) { console.error(e); $('export-error').textContent = 'PDF maken is mislukt. Je antwoorden blijven bewaard. ' + e.message; }
    finally { button.disabled = false; button.textContent = 'Download PDF'; }
  }
  /* Soft countdown: counts down from durationMinutes while the exam is open, never locks.
     Only active time counts (gaps over 5 s, e.g. a closed tab, are skipped), so a resumed attempt continues where it stopped. */
  let lastTick = 0, ticks = 0;
  function tick() {
    if (!state) return;
    const now = Date.now();
    if (lastTick) state.activeMs = (state.activeMs || 0) + Math.min(now - lastTick, 5000);
    lastTick = now;
    const left = Math.round((config.durationMinutes * 60000 - (state.activeMs || 0)) / 1000), over = left < 0, s = Math.abs(left);
    const label = $('clock-label');
    if (label) label.textContent = over ? 'Richttijd voorbij' : 'Resterende tijd';
    $('clock-value').textContent = `${over ? '+' : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    $('clock').classList.toggle('over', over);
    if (++ticks % 15 === 0) persist();
  }

  /* ---------- events ---------- */
  document.addEventListener('input', event => {
    const path = event.target.dataset.a; if (!path || !state) return;
    if (event.target.type === 'checkbox' || event.target.type === 'radio') return;
    setPath(path, event.target.value);
    const q = byId[current];
    if (q?.type === 'maze' && /\.code$/.test(path)) refreshMarking(q.tasks[activeTab[q.id] || 0]);
    if (q?.tasks && /\.code$/.test(path)) refreshTabs(q);
    changed();
  });
  document.addEventListener('change', event => {
    const t = event.target; if (!state) return;
    if (t.dataset.mode) {
      const a = state.answers[t.dataset.mode];
      if (a.mode === 'blocks' && live.maze) { const c = live.maze.capture(); a.blocks = c.workspace; a.generated = c.code; }
      a.mode = t.value; changed(); render(current, false); return;
    }
    const path = t.dataset.a; if (!path) return;
    if (t.type === 'checkbox') setPath(path, t.checked);
    else if (t.tagName === 'SELECT' || t.type === 'radio') setPath(path, t.value);
    else return;
    changed();
  });
  document.addEventListener('click', event => {
    const b = event.target.closest('button'); if (!b || !state) return;
    const d = b.dataset;
    if (d.go) return render(d.go);
    if (d.tab) { const [qid, i] = d.tab.split(':'); activeTab[qid] = Number(i); return render(qid, false); }
    if (d.check) return showFeedback(byId[d.check]);
    if (d.run && live.maze) { const a = state.answers[d.run]; live.maze.run(a.mode === 'code' ? a.code : live.maze.capture().code); return; }
    if (d.reset && live.maze) return live.maze.reset();
    if (d.turtleRun) return runTurtle(d.turtleRun);
    if (d.turtleFinish) return live.turtle?.finish();
    if (d.draw && live.draw) return live.draw[d.draw]();
    if (d.tool) { markTool = d.tool; document.querySelectorAll('[data-tool]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); return; }
    if (d.mark) {
      const [id, idx] = d.mark.split(':'), a = state.answers[id], src = mazeSource(id);
      if (!a.marks || a.marks.source !== src) a.marks = { source: src, items: {} };
      a.marks.items[idx] = a.marks.items[idx] === markTool ? undefined : markTool;
      if (!a.marks.items[idx]) delete a.marks.items[idx];
      changed(); refreshMarking(byId[current].tasks[activeTab[current] || 0]);
      document.querySelector(`[data-mark="${d.mark}"]`)?.focus();
      return;
    }
    if (b.id === 'review-top' || b.id === 'review-side') return render('review');
    if (b.id === 'export-pdf') return exportPdf();
  });
  window.addEventListener('beforeunload', persist);
  document.addEventListener('visibilitychange', persist);

  /* ---------- start ---------- */
  function start(identity, resume) {
    let saved = null;
    if (resume) { try { const id = localStorage.getItem(prefix + 'active'); saved = id && JSON.parse(localStorage.getItem(prefix + id)); } catch (e) { saved = null; } }
    state = validSaved(saved, identity) ? saved : fresh(identity);
    $('gate').hidden = true; $('exam').hidden = false; $('review-top').hidden = false; $('clock').hidden = false;
    $('identity-label').textContent = identity.name ? identity.name + (identity.className ? ' · ' + identity.className : '') : '';
    persist(); render(questions[0].id, false); tick(); lastTick = 0; clearInterval(clock); clock = setInterval(tick, 1000);
  }
  function formatClass() { const el = $('student-class'); if (!el) return; let v = el.value.trim().toUpperCase(); if (/^[1-6]$/.test(v)) v = '1STEAM' + v; el.value = v; }
  $('start-form').addEventListener('submit', event => {
    event.preventDefault(); formatClass();
    if (!$('start-form').checkValidity()) { $('start-form').reportValidity(); return; }
    if (config.startPassword && $('start-password').value !== config.startPassword) { $('gate-error').textContent = 'Het startwachtwoord is niet correct.'; return; }
    const identity = !$('student-class') ? { name: $('student-name').value.trim() } : { name: $('student-name').value.trim(), className: $('student-class').value, number: $('student-number').value.trim() };
    const resume = !$('new-attempt').checked;
    if (!practice && resume) {
      try { const id = localStorage.getItem(prefix + 'active'); const saved = id && JSON.parse(localStorage.getItem(prefix + id)); if (!validSaved(saved, identity)) throw new Error(); }
      catch (e) { $('gate-error').textContent = 'Geen opgeslagen poging gevonden voor deze naam, klas en dit examen. Kies een nieuwe poging of vraag je leerkracht om hulp.'; return; }
    }
    start(identity, resume);
  });
  $('student-class')?.addEventListener('blur', formatClass);
  document.title = config.title;
  $('gate-title').textContent = config.title;
  $('gate-subtitle').textContent = config.subtitle || '';
  const setText = (id, value) => { const el = $(id); if (el) el.textContent = value; };
  setText('guide-minutes', config.durationMinutes);
  if ($('guide-minutes-top')) $('guide-minutes-top').textContent = config.durationMinutes + ' min';
  setText('total-points', fmt(config.totalPoints));
  setText('question-count', questions.length);
  window.ExamApp = { config, getState: () => state, render, questions };
})();
