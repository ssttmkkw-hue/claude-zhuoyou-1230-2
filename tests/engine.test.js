// 运行：node tests/engine.test.js（无需安装依赖）
'use strict';
const assert = require('node:assert');
require('../js/data.js'); require('../js/engine.js'); require('../js/ai.js'); require('../js/art.js');
const D = globalThis.Dream, { newGame, act, viewFor, score, pending } = D.engine;
let n = 0;
const test = (name, f) => { f(); n++; console.log('✓ ' + name); };
const A = (st, type, x) => Object.assign({ type, seat: 0, gameId: st.gameId, seq: st.seq }, x);
const ok = (st, type, x) => { const r = act(st, A(st, type, x)); assert(r.ok, r.error); return r.state; };
const pick = (st, i = 0, j = 0) => { const card = st.hands[0][i]; return { card, line: D.linesFor(card)[j].id }; };
const choose = (st, seat, x) => ok(ok(st, 'draft', { seat, ...x }), 'lock', { seat });
const toSubmit = (seed) => { const g = newGame(seed); return choose(g, 0, pick(g)); };
const toVote = (seed) => { let g = toSubmit(seed); for (const s of [1, 2, 3]) g = choose(g, s, { card: g.hands[s][0] }); return g; };
const voteFor = (g, seat, author) => choose(g, seat, { no: g.order.indexOf(author) });
const playAll = (seed, watch) => { let g = newGame(seed); while (g.phase !== 'over') { g = g.phase === 'reveal' ? ok(g, 'next') : D.ai.step(g, pending(g)[0]); if (watch) watch(g); } return g; };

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
  for (let k = 0; k < 40; k++) g = ok(g, 'draft', pick(g, k % 4, k % 6));
  assert.deepEqual(g.hands[0], hand); assert.equal(g.phase, 'compose');
  g = ok(g, 'clear'); assert.equal(g.drafts[0], null);
  assert.equal(act(g, A(g, 'lock')).error, 'no-draft');
});
test('出题锁定只处理一次，只公开句子', () => {
  let g = newGame(9); const p = pick(g, 2, 3);
  g = ok(g, 'draft', p); const a = A(g, 'lock');
  g = act(g, a).state;
  assert.equal(act(g, a).error, 'stale-seq'); assert.equal(act(g, A(g, 'lock')).error, 'wrong-seat');
  assert.equal(g.hands[0].length, 3); assert.equal(viewFor(g, 0).myCard, p.card);
  for (const seat of [1, 2, 3]) { const v = viewFor(g, seat); assert.equal(v.publicLine, p.line); assert(!JSON.stringify(v).includes(p.card)); }
});
test('他席视图不随暗选变化：出题、交图', () => {
  const g = newGame(11);
  assert.deepEqual(viewFor(ok(g, 'draft', pick(g, 0)), 1), viewFor(ok(g, 'draft', pick(g, 1)), 1));
  const h = toSubmit(11), [a, b] = h.hands[1].map((card) => choose(h, 1, { card }));
  for (const seat of [0, 2, 3]) assert.deepEqual(viewFor(a, seat), viewFor(b, seat));
});
test('拒绝非法出题且局面不变', () => {
  const g = newGame(13), p = pick(g), snap = JSON.stringify(g), other = g.hands[1][0];
  const bad = D.LINES.find((l) => !l.cards.includes(p.card)).id;
  for (const [x, e] of [[{ ...p, seat: 1 }, 'wrong-seat'], [{ ...p, gameId: 'x' }, 'stale-game'], [{ card: other, line: D.linesFor(other)[0].id }, 'not-in-hand'], [{ card: p.card, line: bad }, 'line-mismatch'], [{ card: p.card, line: 'zz' }, 'line-mismatch']])
    assert.equal(act(g, A(g, 'draft', x)).error, e);
  assert.equal(act(g, A(g, 'boo')).error, 'unknown-action'); assert.equal(act(g, A(g, 'next')).error, 'wrong-phase');
  assert.equal(JSON.stringify(g), snap);
});
test('拒绝非法交图：说书人再交、他人手牌、重复交', () => {
  let g = toSubmit(17);
  assert.equal(act(g, A(g, 'draft', { card: g.hands[0][0] })).error, 'wrong-seat');
  assert.equal(act(g, A(g, 'draft', { seat: 1, card: g.hands[2][0] })).error, 'not-in-hand');
  g = choose(g, 1, { card: g.hands[1][0] });
  assert.equal(act(g, A(g, 'draft', { seat: 1, card: g.hands[1][0] })).error, 'wrong-seat');
  assert.equal(g.phase, 'submit'); assert.equal(g.order, null);
});
test('拒绝非法投票：自投、改票、说书人投票、不存在的编号', () => {
  let g = toVote(19); const snap = JSON.stringify(g);
  assert.equal(act(g, A(g, 'draft', { seat: 1, no: g.order.indexOf(1) })).error, 'self-vote');
  assert.equal(act(g, A(g, 'draft', { no: 1 })).error, 'wrong-seat');
  for (const no of [-1, 4, 1.5, '1', undefined]) assert.equal(act(g, A(g, 'draft', { seat: 1, no })).error, 'no-such-card');
  assert.equal(JSON.stringify(g), snap);
  g = voteFor(g, 1, 0);
  assert.equal(act(g, A(g, 'draft', { seat: 1, no: g.order.indexOf(2) })).error, 'wrong-seat');
});
test('投票视图：只标本人图，不含作者与他人的票', () => {
  const g = toVote(23);
  for (const seat of [0, 1, 2, 3]) {
    const v = viewFor(g, seat);
    assert.deepEqual(v.options.map((o) => Object.keys(o).join()), Array(4).fill('card,mine'));
    assert.deepEqual(v.options.filter((o) => o.mine).map((o) => o.card), [g.subs[seat]]);
    assert(!('order' in v) && !('subs' in v) && !('votes' in v) && !('seed' in v) && !('rng' in v) && !('deck' in v));
  }
  assert.deepEqual(viewFor(voteFor(g, 1, 0), 2), viewFor(voteFor(g, 1, 3), 2));
  // 牌面不变、只对调说书人与丁的作者身份：乙丙看到的完全相同，机器投票也相同
  const swap = { ...g, order: g.order.map((s) => (s === 0 ? 3 : s === 3 ? 0 : s)), subs: [g.subs[3], g.subs[1], g.subs[2], g.subs[0]] };
  for (const seat of [1, 2]) {
    assert.deepEqual(viewFor(g, seat), viewFor(swap, seat));
    assert.deepEqual(D.ai.decide(viewFor(g, seat), D.ai.seedFor(g, seat)), D.ai.decide(viewFor(swap, seat), D.ai.seedFor(swap, seat)));
  }
});
test('混洗：作者落在各编号的次数均匀', () => {
  const N = 4000, count = [0, 0, 0, 0];
  for (let s = 0; s < N; s++) count[toVote(s).order.indexOf(0)]++;
  for (const c of count) assert(Math.abs(c - N / 4) < 120, count.join());
});
test('设计稿三组票型，经完整动作结算', () => {
  for (const [votes, outcome, base, lure, total] of [
    [[0, 0, 1], 'some', [3, 3, 3, 0], [0, 1, 0, 0], [3, 4, 3, 0]],
    [[0, 0, 0], 'all', [0, 2, 2, 2], [0, 0, 0, 0], [0, 2, 2, 2]],
    [[2, 1, 1], 'none', [0, 2, 2, 2], [0, 2, 1, 0], [0, 4, 3, 2]]]) {
    let g = toVote(29); votes.forEach((to, i) => { g = voteFor(g, i + 1, to); });
    const h = g.history[0]; assert.equal(g.phase, 'reveal'); assert.equal(h.outcome, outcome);
    assert.deepEqual(h.rows.map((r) => r.base), base); assert.deepEqual(h.rows.map((r) => r.lure), lure);
    assert.deepEqual(g.scores, total);
  }
});
test('穷举全部 108 种合法票型：分项与规则一致', () => {
  let k = 0;
  for (let sp = 0; sp < 4; sp++) for (let c = 0; c < 64; c++) {
    const v = [null, null, null, null]; [0, 1, 2, 3].filter((i) => i !== sp).forEach((i, j) => { v[i] = (c >> (2 * j)) & 3; });
    if (v.some((to, i) => to === i)) continue; k++;
    const r = score(sp, v), hits = v.filter((x) => x === sp).length, sum = r.rows.reduce((a, x) => a + x.total, 0);
    assert.equal(r.rows[sp].total, hits === 1 || hits === 2 ? 3 : 0);
    assert.equal(sum, (hits === 0 || hits === 3 ? 6 : 3 + 3 * hits) + (3 - hits));
  }
  assert.equal(k, 108);
});
test('整局：四席各出题一次，每轮各耗一图，结算不重复，同种子一致', () => {
  for (let s = 0; s < 200; s++) {
    const g = playAll(s, (x) => { if (x.phase === 'compose') assert(x.hands.every((h) => h.length === 5 - x.round)); });
    assert.deepEqual(g.history.map((h) => h.speaker), [0, 1, 2, 3]); assert(g.hands.every((h) => !h.length));
    assert.equal(new Set(g.history.flatMap((h) => h.options.map((o) => o.card))).size, 16);
    assert.deepEqual(g.scores, [0, 1, 2, 3].map((i) => g.history.reduce((a, h) => a + h.rows[i].total, 0)));
    assert.equal(act(g, A(g, 'next')).error, 'wrong-phase'); assert.deepEqual(g, playAll(s));
  }
});
test('补牌：牌堆够时每席补一张，末轮后不补', () => {
  let g = toVote(31); g = { ...g, rounds: 2, deck: ['x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7', 'x8'] };
  for (const s of [1, 2, 3]) g = voteFor(g, s, 0);
  const a = A(g, 'next'); g = act(g, a).state; assert.equal(act(g, a).error, 'stale-seq');
  assert(g.hands.every((h) => h.length === 4)); assert.equal(g.hands[1][3], 'x1'); assert.equal(g.deck.length, 4); assert.equal(g.speaker, 1);
  g = ok({ ...g, phase: 'reveal' }, 'next'); assert.equal(g.phase, 'over'); assert.equal(g.deck.length, 4);
});
{ const t = { none: 0, some: 0, all: 0 }; for (let s = 0; s < 1000; s++) for (const h of playAll(s).history) t[h.outcome]++;
  console.log('  占位机器自对局 4000 轮：', JSON.stringify(t)); }
console.log(n + ' 项通过');
