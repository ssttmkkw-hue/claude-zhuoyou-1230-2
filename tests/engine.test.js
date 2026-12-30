// 运行：node tests/engine.test.js（无需安装依赖）
'use strict';
const assert = require('node:assert');
require('../js/data.js'); require('../js/engine.js'); require('../js/art.js');
const D = globalThis.Dream, { newGame, act, viewFor } = D.engine;
let n = 0;
const test = (name, f) => { f(); n++; console.log('✓ ' + name); };
const A = (st, type, x) => Object.assign({ type, seat: 0, gameId: st.gameId, seq: st.seq }, x);
const pick = (st, i = 0, j = 0) => { const card = st.hands[0][i]; return { card, line: D.linesFor(card)[j].id }; };

test('数据：每图六句，每句三图，图句至少共享一个标签', () => {
  assert.equal(D.CARDS.length, 16); assert.equal(D.LINES.length, 32);
  assert.equal(new Set(D.LINES.map((l) => l.text)).size, 32);
  for (const c of D.CARDS) assert.equal(D.linesFor(c.id).length, 6, c.id);
  for (const l of D.LINES) {
    assert.equal(new Set(l.cards).size, 3, l.id);
    for (const id of l.cards) {
      const c = D.cardById[id];
      assert(['obj', 'act', 'mood'].some((k) => l.tags[k].some((x) => c.tags[k].includes(x))), l.id + '/' + id);
    }
  }
  assert.deepEqual(D.ART_IDS.slice().sort(), D.CARDS.map((c) => c.id));
  for (const c of D.CARDS) assert(!/NaN|undefined/.test(D.drawCard(c.id)), c.id);
});
test('发牌：同种子一致，四席各四张且不重复', () => {
  for (let s = 0; s < 300; s++) {
    const g = newGame(s); assert.deepEqual(g, newGame(s));
    assert.equal(new Set(g.hands.flat()).size, 16); assert(g.hands.every((h) => h.length === 4));
  }
  assert.notDeepEqual(newGame(1).hands, newGame(2).hands);
});
test('预选可反复更换和撤销，不耗牌', () => {
  let g = newGame(7); const hand = g.hands[0].slice();
  for (let k = 0; k < 40; k++) { const r = act(g, A(g, 'draft', pick(g, k % 4, k % 6))); assert(r.ok); g = r.state; }
  assert.deepEqual(g.hands[0], hand); assert.equal(g.phase, 'compose');
  g = act(g, A(g, 'clear')).state; assert.equal(g.draft, null);
  assert.equal(act(g, A(g, 'lock')).error, 'no-draft');
});
test('锁定只处理一次，只公开句子', () => {
  let g = newGame(9); const p = pick(g, 2, 3);
  g = act(g, A(g, 'draft', p)).state; const a = A(g, 'lock');
  g = act(g, a).state;
  assert.equal(act(g, a).error, 'stale-seq'); assert.equal(act(g, A(g, 'lock')).error, 'wrong-phase');
  assert.equal(g.hands[0].length, 3); assert.equal(viewFor(g, 0).myCard, p.card);
  for (const seat of [1, 2, 3]) { const v = viewFor(g, seat); assert.equal(v.publicLine, p.line); assert(!JSON.stringify(v).includes(p.card)); }
});
test('他席视图不随暗选变化', () => {
  const g = newGame(11), b = pick(g, 0), c = pick(g, 1);
  assert.deepEqual(viewFor(act(g, A(g, 'draft', b)).state, 1), viewFor(act(g, A(g, 'draft', c)).state, 1));
});
test('拒绝非法动作且局面不变', () => {
  const g = newGame(13), p = pick(g), snap = JSON.stringify(g), other = g.hands[1][0];
  const bad = D.LINES.find((l) => !l.cards.includes(p.card)).id;
  for (const [x, e] of [[{ ...p, seat: 1 }, 'wrong-seat'], [{ ...p, gameId: 'x' }, 'stale-game'], [{ card: other, line: D.linesFor(other)[0].id }, 'not-in-hand'], [{ card: p.card, line: bad }, 'line-mismatch'], [{ card: p.card, line: 'zz' }, 'line-mismatch']])
    assert.equal(act(g, A(g, 'draft', x)).error, e);
  assert.equal(act(g, A(g, 'boo')).error, 'unknown-action'); assert.equal(JSON.stringify(g), snap);
});
console.log(n + ' 项通过');
