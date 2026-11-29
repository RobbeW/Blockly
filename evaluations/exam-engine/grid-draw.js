/* Grid drawing tool: the digital "lat en potlood" for trace questions.
 * © 2026 Robbe Wulgaert · AI in de Klas · robbewulgaert.be
 * API: GridDraw.mount(canvas, {bounds, segments, readOnly, onChange, snap})
 *      GridDraw.render(canvas, bounds, segments, {solution})
 *      GridDraw.units(segments, snap) -> Set of normalised unit edges
 * Turtle coordinates: (0, 0) is the start, y points up, one cell is `snap` pixels.
 */
(function (root) {
  'use strict';
  const PURPLE = '#5200ff';

  function layout(canvas, bounds) {
    const margin = 34;
    const w = bounds.xmax - bounds.xmin, h = bounds.ymax - bounds.ymin;
    const scale = Math.min((canvas.width - 2 * margin) / w, (canvas.height - 2 * margin) / h);
    const ox = (canvas.width - w * scale) / 2, oy = (canvas.height - h * scale) / 2;
    return {
      scale,
      toPx: (x, y) => ({ x: ox + (x - bounds.xmin) * scale, y: oy + (bounds.ymax - y) * scale }),
      toWorld: (px, py) => ({ x: bounds.xmin + (px - ox) / scale, y: bounds.ymax - (py - oy) / scale }),
    };
  }

  function drawGrid(ctx, canvas, bounds, L, snap) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.lineWidth = 1;
    for (let x = bounds.xmin; x <= bounds.xmax + 1e-9; x += snap) {
      const a = L.toPx(x, bounds.ymin), b = L.toPx(x, bounds.ymax);
      ctx.strokeStyle = Math.abs(x) < 1e-9 ? '#b9a6ff' : '#d9d9d9'; ctx.lineWidth = Math.abs(x) < 1e-9 ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    for (let y = bounds.ymin; y <= bounds.ymax + 1e-9; y += snap) {
      const a = L.toPx(bounds.xmin, y), b = L.toPx(bounds.xmax, y);
      ctx.strokeStyle = Math.abs(y) < 1e-9 ? '#b9a6ff' : '#d9d9d9'; ctx.lineWidth = Math.abs(y) < 1e-9 ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
  }

  function drawStart(ctx, L) {
    const o = L.toPx(0, 0);
    ctx.save();
    ctx.fillStyle = PURPLE; ctx.strokeStyle = PURPLE; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(o.x, o.y, 6, 0, 2 * Math.PI); ctx.fill();
    ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(o.x, o.y - 30); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(o.x, o.y - 38); ctx.lineTo(o.x - 7, o.y - 26); ctx.lineTo(o.x + 7, o.y - 26); ctx.closePath(); ctx.fill();
    ctx.font = 'bold 13px Roboto, Arial, sans-serif';
    ctx.fillStyle = '#ffffffd9'; ctx.fillRect(o.x + 8, o.y + 5, 82, 18);
    ctx.fillStyle = PURPLE; ctx.fillText('Start (0, 0)', o.x + 10, o.y + 18);
    ctx.restore();
  }

  function drawSegments(ctx, L, segments, colour, width) {
    ctx.save(); ctx.lineCap = 'round'; ctx.strokeStyle = colour; ctx.lineWidth = width;
    for (const [x1, y1, x2, y2] of segments) {
      const a = L.toPx(x1, y1), b = L.toPx(x2, y2);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.restore();
  }

  function render(canvas, bounds, segments, { snap = 50, solution = null } = {}) {
    const ctx = canvas.getContext('2d'), L = layout(canvas, bounds);
    drawGrid(ctx, canvas, bounds, L, snap);
    if (solution) drawSegments(ctx, L, solution, '#3dffd0', 9);
    drawSegments(ctx, L, segments || [], '#160033', 4);
    drawStart(ctx, L);
    return canvas;
  }

  /* Split segments into unit edges between neighbouring grid points so that
   * one long line and several short lines on the same path compare equal. */
  function units(segments, snap = 50) {
    const out = new Set();
    const key = (a, b) => {
      const p = [Math.round(a.x), Math.round(a.y)], q = [Math.round(b.x), Math.round(b.y)];
      return (p[0] < q[0] || (p[0] === q[0] && p[1] <= q[1]) ? [p, q] : [q, p]).flat().join(',');
    };
    for (const s of segments || []) {
      const [x1, y1, x2, y2] = Array.isArray(s) ? s : [s.x1, s.y1, s.x2, s.y2];
      const dx = x2 - x1, dy = y2 - y1;
      const onGrid = [x1, y1, x2, y2].every(v => Math.abs(v / snap - Math.round(v / snap)) < 1e-6);
      const steps = Math.max(Math.abs(dx), Math.abs(dy)) / snap;
      const straight = Math.abs(dx) < 1e-6 || Math.abs(dy) < 1e-6 || Math.abs(Math.abs(dx) - Math.abs(dy)) < 1e-6;
      if (onGrid && straight && steps >= 1) {
        const n = Math.round(steps);
        for (let i = 0; i < n; i++) out.add(key({ x: x1 + dx * i / n, y: y1 + dy * i / n }, { x: x1 + dx * (i + 1) / n, y: y1 + dy * (i + 1) / n }));
      } else if (Math.hypot(dx, dy) > 1e-6) out.add(key({ x: x1, y: y1 }, { x: x2, y: y2 }));
    }
    return out;
  }

  function mount(canvas, { bounds, segments = [], readOnly = false, onChange, snap = 50 } = {}) {
    const ctx = canvas.getContext('2d');
    let L = layout(canvas, bounds), pending = null, hover = null;
    let cursor = { x: 0, y: 0 };
    const state = segments.map(s => s.slice());

    function snapPoint(p) {
      const x = Math.round(p.x / snap) * snap, y = Math.round(p.y / snap) * snap;
      return { x: Math.min(bounds.xmax, Math.max(bounds.xmin, x)), y: Math.min(bounds.ymax, Math.max(bounds.ymin, y)) };
    }
    function paint() {
      L = layout(canvas, bounds);
      drawGrid(ctx, canvas, bounds, L, snap);
      drawSegments(ctx, L, state, '#160033', 4);
      if (pending && hover) drawSegments(ctx, L, [[pending.x, pending.y, hover.x, hover.y]], '#5200ff88', 4);
      drawStart(ctx, L);
      const mark = (p, colour) => { const q = L.toPx(p.x, p.y); ctx.save(); ctx.strokeStyle = colour; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(q.x, q.y, 9, 0, 2 * Math.PI); ctx.stroke(); ctx.restore(); };
      if (pending) mark(pending, '#00a275');
      if (document.activeElement === canvas) mark(cursor, '#5200ff');
    }
    function changed() { paint(); onChange?.(state.map(s => s.slice())); }
    function choose(p) {
      if (readOnly) return;
      if (!pending) { pending = p; paint(); return; }
      if (pending.x !== p.x || pending.y !== p.y) {
        state.push([pending.x, pending.y, p.x, p.y]);
        pending = p; // continue drawing from the end point, like a pen
        changed();
      } else { pending = null; paint(); }
    }
    function pointFromEvent(event) {
      const r = canvas.getBoundingClientRect();
      const px = (event.clientX - r.left) * canvas.width / r.width, py = (event.clientY - r.top) * canvas.height / r.height;
      return snapPoint(L.toWorld(px, py));
    }
    const onClick = event => { cursor = pointFromEvent(event); choose(cursor); };
    const onMove = event => { if (pending) { hover = pointFromEvent(event); paint(); } };
    const onKey = event => {
      const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
      if (moves[event.key]) {
        event.preventDefault();
        cursor = snapPoint({ x: cursor.x + moves[event.key][0] * snap, y: cursor.y + moves[event.key][1] * snap });
        hover = cursor; paint();
      } else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(cursor); }
      else if (event.key === 'Escape') { pending = null; paint(); }
    };
    canvas.addEventListener('click', onClick);
    canvas.addEventListener('mousemove', onMove);
    canvas.addEventListener('keydown', onKey);
    canvas.addEventListener('focus', paint);
    canvas.addEventListener('blur', paint);
    paint();
    return {
      penUp() { pending = null; paint(); },
      undo() { if (readOnly || !state.length) return; state.pop(); pending = null; changed(); },
      clear() { if (readOnly) return; state.length = 0; pending = null; changed(); },
      dispose() {
        canvas.removeEventListener('click', onClick); canvas.removeEventListener('mousemove', onMove);
        canvas.removeEventListener('keydown', onKey); canvas.removeEventListener('focus', paint); canvas.removeEventListener('blur', paint);
      },
    };
  }

  root.GridDraw = { mount, render, units };
})(typeof window !== 'undefined' ? window : globalThis);
