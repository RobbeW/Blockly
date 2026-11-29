/* Verify an exam-engine config (practice or exam).
 * Usage: node scripts/exam-check.cjs [path/to/config.js]   (default: evaluations/exam-practice/config.js)
 * Checks point totals, maze reachability and model solutions, turtle models, trace-choice keys and ordering keys.
 */
'use strict';
const path = require('path');
const Turtle = require('../evaluations/chapter-2/turtle-engine.js');

const file = path.resolve(process.argv[2] || path.join(__dirname, '../evaluations/exam-practice/config.js'));
global.window = {};
require(file);
const config = window.EXAM_CONFIG;
let problems = 0;
const fail = message => { problems++; console.error('FOUT: ' + message); };
const near = (a, b) => Math.abs(a - b) < 1e-9;

function runMaze(maze, code, max = 5000) {
  const grid = maze.map, rows = grid.length, cols = grid[0].length;
  let { x, y } = maze.start, dir = maze.start.dir || 0, ticks = 0;
  const tick = () => { if (++ticks > max) throw new Error('staplimiet'); };
  const open = (px, py) => py >= 0 && py < rows && px >= 0 && px < cols && grid[py][px] !== '#';
  const delta = d => [[0, -1], [1, 0], [0, 1], [-1, 0]][d];
  const api = {
    moveForward() { tick(); const d = delta(dir); if (open(x + d[0], y + d[1])) { x += d[0]; y += d[1]; } },
    turnLeft() { tick(); dir = (dir + 3) % 4; }, turnRight() { tick(); dir = (dir + 1) % 4; },
    isPathAhead() { tick(); const d = delta(dir); return open(x + d[0], y + d[1]); },
    isPathLeft() { tick(); const d = delta((dir + 3) % 4); return open(x + d[0], y + d[1]); },
    isPathRight() { tick(); const d = delta((dir + 1) % 4); return open(x + d[0], y + d[1]); },
    notDone() { tick(); return x !== maze.goal.x || y !== maze.goal.y; },
  };
  api.isPathForward = api.isPathAhead;
  try { Function(...Object.keys(api), '"use strict";' + code)(...Object.values(api)); }
  catch (e) { return 'error: ' + e.message; }
  return x === maze.goal.x && y === maze.goal.y ? 'reached' : 'not-reached';
}

let total = 0;
for (const part of config.parts) {
  let partSum = 0;
  for (const q of part.questions) {
    partSum += q.points;
    const subs = q.items || q.situations || q.tasks;
    if (subs && subs.every(s => typeof s.points === 'number')) {
      const sum = subs.filter(s => !s.bonus).reduce((t, s) => t + s.points, 0);
      if (!near(sum, q.points)) fail(`${q.id}: deelpunten ${sum} ≠ ${q.points}`);
    }
    if (q.type === 'maze') for (const t of q.tasks) {
      if (t.maze.map.some(r => r.length !== t.maze.map[0].length)) fail(`${t.id}: map is niet rechthoekig`);
      if (t.model) { const r = runMaze(t.maze, t.model); if (r !== 'reached') fail(`${t.id}: modeloplossing → ${r}`); }
    }
    if (q.type === 'turtle-code') for (const t of q.tasks) {
      if (!t.model && !t.segments) fail(`${t.id}: geen model en geen doelfiguur`);
      if (t.model) { const r = Turtle.run(t.model); if (r.status !== 'ok') fail(`${t.id}: ${r.message}`); if (t.colour && r.segments.some(s => s.color !== t.colour.toLowerCase())) fail(`${t.id}: kleur klopt niet met model`); }
    }
    if (q.type === 'trace-draw') for (const t of q.tasks) {
      const r = Turtle.run(t.code);
      if (r.status !== 'ok') { fail(`${t.id}: ${r.message}`); continue; }
      for (const s of r.segments) for (const [x, y] of [[s.x1, s.y1], [s.x2, s.y2]])
        if (x < t.grid.xmin - 1e-6 || x > t.grid.xmax + 1e-6 || y < t.grid.ymin - 1e-6 || y > t.grid.ymax + 1e-6) { fail(`${t.id}: (${x.toFixed(0)}, ${y.toFixed(0)}) valt buiten het rooster`); break; }
    }
    if (q.type === 'trace-choice') for (const t of q.tasks) {
      const counts = Object.fromEntries(t.options.map(o => [o.id, Turtle.run(o.code).segments.length]));
      if (t.answer && counts[t.answer.choice] !== t.answer.count) fail(`${t.id}: optie ${t.answer.choice} tekent ${counts[t.answer.choice]} lijnstukken, sleutel zegt ${t.answer.count}`);
    }
    const orderings = q.type === 'ordering' ? [q] : q.type === 'mixed' ? q.items.filter(i => i.kind === 'ordering') : [];
    for (const o of orderings) if (o.answer && [...o.answer].sort((a, b) => a - b).join() !== o.items.map((_, i) => i + 1).join()) fail(`${o.id}: volgordesleutel is geen permutatie`);
  }
  if (!near(partSum, part.points)) fail(`${part.id}: ${partSum} ≠ ${part.points}`);
  total += partSum;
}
if (!near(total, config.totalPoints)) fail(`totaal ${total} ≠ ${config.totalPoints}`);
const count = config.parts.reduce((n, p) => n + p.questions.length, 0);
console.log(problems ? `${problems} probleem/problemen in ${path.basename(path.dirname(file))}` : `OK · ${config.title} · ${count} vragen · ${total} punten`);
process.exitCode = problems ? 1 : 0;
