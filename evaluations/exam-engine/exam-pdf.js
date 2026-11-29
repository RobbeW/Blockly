/* PDF export for the generic exam app. © 2026 Robbe Wulgaert · AI in de Klas · robbewulgaert.be */
(function () {
  'use strict';
  const fmt = n => Number(n).toLocaleString('nl-BE');
  const safe = v => String(v).normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 80) || 'leerling';
  const CALL = /\b(moveForward|turnLeft|turnRight|isPathAhead|isPathForward|isPathLeft|isPathRight|notDone)\s*\(\s*\)/g;

  async function create(config, state, helpers) {
    const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true });
    for (const [file, family, style] of [['NotoSans-Regular.ttf', 'Noto', 'normal'], ['NotoSans-Bold.ttf', 'Noto', 'bold'], ['NotoSansMono-Regular.ttf', 'Code', 'normal']]) {
      const inline = window.ASSESSMENT_ASSETS?.['assessment/vendor/fonts/' + file];
      if (!inline) throw new Error('Een PDF-lettertype ontbreekt.');
      pdf.addFileToVFS(file, inline.split(',')[1]); pdf.addFont(file, family, style);
    }
    const margin = 18, width = 174, bottom = 278;
    let y = 22;
    const font = (mono, bold, size) => { pdf.setFont(mono ? 'Code' : 'Noto', bold ? 'bold' : 'normal'); pdf.setFontSize(size); pdf.setTextColor(22, 0, 51); };
    const space = h => { if (y + h > bottom) { pdf.addPage(); y = 22; } };
    function text(value, { bold = false, size = 10, gap = 2.5, color, indent = 0 } = {}) {
      font(false, bold, size); const lh = size * 0.47;
      for (const line of pdf.splitTextToSize(String(value ?? ''), width - indent)) { space(lh + 1); if (color) pdf.setTextColor(...color); pdf.text(line, margin + indent, y); y += lh; }
      y += gap;
    }
    const answer = (v, indent = 4) => text(typeof v === 'string' && v.trim() ? v : '[Geen antwoord]', { indent, color: typeof v === 'string' && v.trim() ? undefined : [120, 112, 135] });
    function code(source, marks = []) {
      if (!String(source || '').trim()) return answer('');
      font(true, false, 9); let at = 0;
      for (const raw of String(source).split('\n')) {
        const chunks = raw.length ? Array.from({ length: Math.ceil(raw.length / 86) }, (_, i) => raw.slice(i * 86, (i + 1) * 86)) : [''];
        chunks.forEach((line, ci) => {
          const start = at + ci * 86; space(5); font(true, false, 9);
          for (const m of marks) {
            const lo = Math.max(m.start, start), hi = Math.min(m.end, start + line.length);
            if (hi > lo) { const l = pdf.getTextWidth(line.slice(0, lo - start)), w = pdf.getTextWidth(line.slice(lo - start, hi - start)); pdf.setFillColor(...(m.kind === 'action' ? [255, 228, 92] : [134, 237, 181])); pdf.rect(margin + 4 + l, y - 3.6, w, 4.8, 'F'); }
          }
          pdf.text(line || ' ', margin + 4, y); y += 4.6;
        });
        at += raw.length + 1;
      }
      y += 3;
    }
    function image(canvas, w = 110) {
      const h = w * canvas.height / canvas.width; space(h + 4);
      pdf.addImage(canvas.toDataURL('image/png'), 'PNG', margin + 4, y, w, h); y += h + 4;
    }
    const heading = value => { space(16); y += 3; text(value, { bold: true, size: 13, color: [82, 0, 255], gap: 3 }); };
    const practice = config.mode === 'practice';

    pdf.setProperties({ title: `${config.title} - ${state.identity.name || 'oefenexamen'}`, author: 'Robbe Wulgaert · AI in de Klas' });
    text(practice ? 'Oefenexamen · ' + config.title : config.title, { bold: true, size: 16, color: [82, 0, 255], gap: 2 });
    if (config.subtitle) text(config.subtitle, { size: 11 });
    text(`${fmt(config.totalPoints)} punten · richttijd ${config.durationMinutes} minuten · ${helpers.questions.length} vragen`, { bold: true });
    const id = state.identity;
    text([id.name ? 'Naam: ' + id.name : 'Naam: –', id.className ? `Klas: ${id.className} · klasnummer: ${id.number}` : '', config.teacher ? 'Leerkracht: ' + config.teacher : '',
      'Gestart: ' + new Date(state.startedAt).toLocaleString('nl-BE', { timeZone: 'Europe/Brussels' }), 'PDF gemaakt: ' + new Date().toLocaleString('nl-BE', { timeZone: 'Europe/Brussels' })].filter(Boolean).join('\n'));
    text(`Examen: ${config.id} · revisie ${config.revision} · poging ${state.attemptId}`, { size: 8, color: [98, 91, 112] });
    if (!practice) text('Bij de programmeervragen levert een oplossing met blokken maximaal de helft van de punten op.', { size: 9 });

    const a = state.answers;
    for (const q of helpers.questions) {
      heading(`${q.number}. ${q.title} · ${fmt(q.points)} ${q.points === 1 ? 'punt' : 'punten'}`);
      if (q.prompt) text(q.prompt, { size: 9, color: [98, 91, 112] });
      switch (q.type) {
        case 'open': q.items.forEach(i => { text(i.label, { bold: true, size: 9.5 }); answer(a[i.id]); }); break;
        case 'mixed': q.items.forEach(i => {
          text(i.label, { bold: true, size: 9.5 });
          if (i.kind === 'ordering') i.items.forEach((s, k) => text(`${a[i.id][k] || '–'}  ·  ${s}`, { indent: 4 })); else answer(a[i.id]);
        }); break;
        case 'ordering': q.items.forEach((s, k) => text(`${a[q.id][k] || '–'}  ·  ${s}`, { indent: 4 })); break;
        case 'ct-table': q.rows.forEach((r, i) => {
          const v = a[q.id][i];
          text(`Rij ${i + 1}`, { bold: true, size: 9.5 });
          text(`Volgorde: ${r.order ? r.order + ' (gegeven)' : v.order || '–'}\nNaam: ${r.name ? r.name + ' (gegeven)' : v.name || '–'}\nUitleg: ${r.description ? r.description + ' (gegeven)' : v.description || '–'}`, { indent: 4 });
        }); break;
        case 'checklist': q.items.forEach((it, i) => text(`[${a[q.id][i] ? 'X' : ' '}]  ${it.text}`, { indent: 4 })); break;
        case 'concepts': q.situations.forEach(s => { text(`${s.label}: ${s.text.join(' ')}`, { bold: true, size: 9.5 }); text('Concept: ' + (a[s.id].concept || '–'), { indent: 4, gap: 1 }); answer(a[s.id].why); }); break;
        case 'translate': q.rows.forEach((r, i) => text(`${r.given === 'js' ? r.js : r.nl}  →  ${a[q.id][i] || '–'}`, { indent: 4 })); break;
        case 'definitions': q.terms.forEach((t, i) => { text(t.term, { bold: true, size: 9.5 }); answer(a[q.id][i]); }); break;
        case 'correction': q.rows.forEach((r, i) => { text(`Fragment ${i + 1} (fout):`, { bold: true, size: 9.5 }); code(r.wrong); text('Verbetering:', { size: 9.5 }); code(a[q.id][i]); }); break;
        case 'code': code(a[q.id].code); if (q.extra) { text(q.extra.label, { bold: true, size: 9.5 }); answer(a[q.id].extra); } break;
        case 'choice': text('Gekozen: ' + (a[q.id] !== '' ? q.options[Number(a[q.id])] : '–'), { indent: 4 }); break;
        case 'trace-choice': q.tasks.forEach(t => { text(`${t.label}: optie ${a[t.id].choice || '–'} · ${a[t.id].count || '–'} lijnstukken`, { indent: 4 }); if (t.why) text(`Uitleg: ${a[t.id].why || '–'}`, { indent: 4 }); }); break;
        case 'trace-draw': q.tasks.forEach(t => {
          text(`${t.label} · ${fmt(t.points)} punten`, { bold: true, size: 9.5 });
          const w = t.grid.xmax - t.grid.xmin, h = t.grid.ymax - t.grid.ymin;
          const c = Object.assign(document.createElement('canvas'), { width: 700, height: Math.round(700 * h / w) });
          window.GridDraw.render(c, t.grid, a[t.id].segments);
          image(c, Math.min(120, 120 * w / Math.max(w, h)));
        }); break;
        case 'maze': q.tasks.forEach(t => {
          const v = a[t.id], src = helpers.mazeSource(t.id);
          text(`${t.label} · ${t.bonus ? '+' + fmt(t.points) + ' bonus' : fmt(t.points) + ' punten'} · ${v.mode === 'blocks' ? 'Blokken (max. de helft van de punten)' : v.mode === 'code' ? 'JavaScript' : 'geen keuze'}`, { bold: true, size: 9.5 });
          if (v.mode === 'blocks') text('Code gegenereerd uit de blokken:', { size: 8.5, color: [98, 91, 112] });
          let marks = [];
          if (t.marking) { const items = helpers.currentMarks(t.id); let k = 0; for (const m of src.matchAll(CALL)) { if (items[k]) marks.push({ start: m.index, end: m.index + m[0].length, kind: items[k] }); k++; } }
          code(src, marks);
          if (t.marking) text(`Markeringen: ${marks.filter(m => m.kind === 'action').length} actie(s) geel, ${marks.filter(m => m.kind === 'condition').length} voorwaarde(n) groen.`, { size: 8.5, indent: 4 });
          text(`Laatste test: ${v.lastRun === 'reached' ? 'doel bereikt' : v.lastRun === 'not-reached' ? 'doel niet bereikt' : v.lastRun === 'error' ? 'fout of oneindige lus' : 'niet getest'}`, { size: 8.5, indent: 4 });
        }); break;
        case 'turtle-code': q.tasks.forEach(t => {
          const v = a[t.id];
          text(`${t.label} · ${fmt(t.points)} punten · ${v.mode === 'blocks' ? 'Blokken (max. de helft van de punten)' : v.mode === 'code' ? 'JavaScript' : 'geen keuze'}`, { bold: true, size: 9.5 });
          let source = v.code;
          if (v.mode === 'blocks') { const inspected = v.blocks ? window.Chapter2Blocks.inspect(v.blocks) : null; source = inspected?.source || ''; text('Code gegenereerd uit de blokken:', { size: 8.5, color: [98, 91, 112] }); }
          code(source);
          const result = helpers.turtleResult(t.id);
          if (result) { const c = Object.assign(document.createElement('canvas'), { width: 700, height: 420 }); window.Chapter2Turtle.draw(c, result); text('Uitvoer:', { size: 8.5, indent: 4 }); image(c, 95); if (result.status !== 'ok') text('Fout: ' + result.message, { size: 8.5, indent: 4 }); }
        }); break;
      }
    }
    const pages = pdf.getNumberOfPages();
    for (let p = 1; p <= pages; p++) { pdf.setPage(p); font(false, false, 8); pdf.setTextColor(98, 91, 112); pdf.text(`${config.title} · ${id.name || ''} · pagina ${p}/${pages}`, margin, 290); }
    const now = new Date(), two = n => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}_${two(now.getHours())}${two(now.getMinutes())}`;
    const filename = `${practice ? 'Oefenexamen' : 'Examen'}_Blockly_${id.className ? id.className + '_' : ''}${safe(id.name)}_${stamp}.pdf`;
    return { blob: pdf.output('blob'), filename };
  }
  window.ExamPDF = { create };
})();
