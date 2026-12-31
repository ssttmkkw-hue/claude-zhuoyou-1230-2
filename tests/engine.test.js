// 运行：node tests/engine.test.js（无需安装依赖）
'use strict';
const assert = require('node:assert');
require('../js/data.js'); require('../js/engine.js'); require('../js/ai.js'); require('../js/bonds.js'); require('../js/daily.js'); require('../js/weekly.js'); require('../js/write.js'); require('../js/art.js'); require('../js/poster.js');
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
const playAll = (seed, watch, mode, rounds) => { let g = newGame(seed, undefined, mode, undefined, rounds); while (g.phase !== 'over') { g = g.phase === 'reveal' ? ok(g, 'next') : D.ai.step(g, pending(g)[0]); if (watch) watch(g); } return g; };

test('数据：96 图四类各 24 幅，144 句，每图六句、每句四图，图句至少共享一个标签', () => {
  assert.equal(D.CARDS.length, 96); assert.equal(D.LINES.length, 144); assert.equal(D.DECKS.at(-1), D.CARDS.length); assert.equal(D.ROUNDS, 8);
  for (const k of Object.keys(D.SCENES)) assert.equal(D.CARDS.filter((c) => c.scene === k).length, 24);
  assert.equal(new Set(D.CARDS.map((c) => c.alt)).size, 96);
  assert.equal(new Set(D.LINES.map((l) => l.text)).size, 144);
  for (const c of D.CARDS) assert.equal(D.linesFor(c.id).length, 6, c.id);
  for (const l of D.LINES) {
    assert.equal(new Set(l.cards).size, 4, l.id);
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
test('一局里每句只用一次：重复用句被拒，任何手牌都还有句可用', () => {
  let g = toVote(6); for (const s of [1, 2, 3]) g = voteFor(g, s, 0);
  const used = g.line, card = D.lineById[used].cards.find((c) => !g.subs.includes(c));
  g = { ...ok(g, 'next'), speaker: 0 }; g.hands = [[card, ...g.hands[0].slice(1)], ...g.hands.slice(1)];
  assert.equal(act(g, A(g, 'draft', { card, line: used })).error, 'line-used');
  ok(g, 'draft', { card, line: D.linesFor(card).find((l) => l.id !== used).id });
  // 穷举 2331890 种四张手牌：至少 14 句可选，多于前七轮用掉的 7 句
  const at = Object.fromEntries(D.LINES.map((l, i) => [l.id, 1n << BigInt(i)])), m = D.CARDS.map((c) => D.linesFor(c.id).reduce((a, l) => a | at[l.id], 0n));
  const bits = (x) => { let k = 0; for (; x; x &= x - 1n) k++; return k; }; let min = 99;
  for (let a = 0; a < 96; a++) for (let b = a + 1; b < 96; b++) for (let c = b + 1; c < 96; c++) { const x = m[a] | m[b] | m[c]; if (bits(x) >= min) continue; for (let d = c + 1; d < 96; d++) min = Math.min(min, bits(x | m[d])); }
  assert.equal(min, 15);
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
test('整局：八轮四席各出题两次，前七轮后补牌、末轮不补，共用 44 图，结算不重复，同种子一致', () => {
  for (let s = 0; s < 200; s++) {
    const g = playAll(s, (x) => { if (x.phase === 'compose') { assert(x.hands.every((h) => h.length === 4)); assert.equal(x.deck.length, 80 - 4 * (x.round - 1)); } });
    assert.deepEqual(g.history.map((h) => h.speaker), [0, 1, 2, 3, 0, 1, 2, 3]); assert(g.hands.every((h) => h.length === 3)); assert.equal(g.deck.length, 52);
    assert.equal(new Set(g.history.flatMap((h) => h.options.map((o) => o.card))).size, 32);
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
const { fit, percentile, kin, decide, explain, seedFor, TASTE } = D.ai;
const setIoU = (a, b) => { const u = new Set([...a, ...b]).size; return u ? a.filter((x) => b.includes(x)).length / u : 0; };
const slowFit = (c, l, w) => D.KINDS.reduce((n, k, i) => n + w[i] * setIoU(D.cardById[c].tags[k], D.lineById[l].tags[k]), 0);
const near = (a, b) => Math.abs(a - b) < 1e-9;
test('贴合度：加权交并比，空并集算零，与另写的算式逐对一致', () => {
  assert.deepEqual(TASTE.slice(1), [[9, 8, 1, 1, 1], [6, 14, 11, 6, 2], [8, 7, 9, 3, 2]]);
  for (const w of [[4, 3, 3, 1, 1], ...TASTE.slice(1)]) for (const c of D.CARDS) for (const l of D.LINES) {
    const n = fit(c.id, l.id, w); assert(Number.isInteger(n)); assert(near(n / 840, slowFit(c.id, l.id, w)));
  }
  D.cardById.tmp = { tags: { obj: [], act: ['睡'], mood: [], idea: [], hue: [] } }; D.lineById.tmp = { tags: { obj: [], act: ['睡'], mood: [], idea: [], hue: [] } };
  assert.equal(fit('tmp', 'tmp', [4, 3, 3, 1, 1]), 3 * 840); delete D.cardById.tmp; delete D.lineById.tmp;
});
test('出题：选中的图句对落在 80% 到 94% 分位，没有时取最近的，且不重复用句', () => {
  for (let s = 0; s < 300; s++) playAll(s, (g) => {
    if (g.phase !== 'compose') return;
    const v = viewFor(g, g.speaker), used = v.history.map((h) => h.line), d = decide(v, seedFor(g, g.speaker));
    const far = (c, l) => { const o = D.CARDS.filter((x) => x.id !== c); return o.filter((x) => slowFit(x.id, l, [4, 3, 3, 1, 1]) < slowFit(c, l, [4, 3, 3, 1, 1]) - 1e-9).length / o.length; };
    const off = (c, l) => { const q = far(c, l); return Math.max(0, 0.8 - q, q - 0.94); };
    assert(v.hand.includes(d.card) && D.lineById[d.line].cards.includes(d.card) && !used.includes(d.line) && !D.isLoose(d.card, d.line));
    for (const c of v.hand) for (const l of D.linesFor(c)) if (!used.includes(l.id) && !D.isLoose(c, l.id)) assert(off(c, l.id) >= off(d.card, d.line) - 1e-9);
  });
});
test('交图与投票：各按本席权重取最高，投票排除自己', () => {
  for (let s = 0; s < 300; s++) playAll(s, (g) => {
    if (g.phase !== 'submit' && g.phase !== 'vote') return;
    for (const seat of pending(g).filter((i) => i)) {
      const v = viewFor(g, seat), d = decide(v, seedFor(g, seat)), vote = g.phase === 'vote';
      const cards = vote ? v.options.filter((o) => !o.mine).map((o) => o.card) : v.hand, got = vote ? v.options[d.no].card : d.card;
      assert(cards.includes(got));
      for (const c of cards) { const a = slowFit(c, v.publicLine, TASTE[seat]), b = slowFit(got, v.publicLine, TASTE[seat]); assert(a <= b + 1e-9); if (near(a, b)) assert(kin(c, v.publicLine).length <= kin(got, v.publicLine).length); }
    }
  });
});
test('对调不可见信息：视图与机器动作都不变', () => {
  let k = 0;
  const same = (a, b, seat) => { const v = viewFor(a, seat); assert.deepEqual(v, viewFor(b, seat)); assert.deepEqual(decide(v, seedFor(a, seat)), decide(viewFor(b, seat), seedFor(b, seat))); k++; };
  for (let s = 0; s < 200; s++) playAll(s, (g) => {
    if (!pending(g).length) return;
    for (const seat of [1, 2, 3].filter((i) => pending(g).includes(i))) {
      const [x, y] = [0, 1, 2, 3].filter((i) => i !== seat), swap = (l) => l.map((e, i) => (i === x ? l[y] : i === y ? l[x] : e));
      if (g.phase === 'vote') { // 对调两张他人图的作者
        same(g, { ...g, subs: swap(g.subs), order: g.order.map((a) => (a === x ? y : a === y ? x : a)) }, seat); continue;
      }
      const rot = (i) => g.hands[i].map((_, j) => g.hands[i === x ? y : x][j] || g.hands[i][j]); // 换掉两席手牌，张数不变
      same(g, { ...g, hands: g.hands.map((h, i) => (i === x || i === y ? rot(i) : h)), rng: g.rng ^ 99 }, seat);
      if (g.phase === 'submit') same(g, { ...g, subs: g.subs.map((c, i) => (i === g.speaker ? g.hands[seat][0] : c)) }, seat); // 换掉说书人的暗图
    }
  });
  assert(k > 2000, String(k));
});
test('投票和交图不读取句子的来源图', () => {
  let g = toVote(41), h = toSubmit(41); const run = () => [1, 2, 3].flatMap((i) => [decide(viewFor(g, i), 5), decide(viewFor(h, i), 5)]), before = run();
  const kept = D.LINES.map((l) => l.cards); D.LINES.forEach((l) => { l.cards = []; });
  assert.deepEqual(run(), before); D.LINES.forEach((l, i) => { l.cards = kept[i]; });
});
test('误判说明：机器每次错投都有依据，标签真实存在', () => {
  const seen = {};
  for (let s = 0; s < 500; s++) for (const h of playAll(s).history) {
    const ans = h.options.find((o) => o.author === h.speaker).card, L = D.lineById[h.line].tags;
    for (const seat of [0, 1, 2, 3]) {
      const m = explain(h, seat);
      if (h.votes[seat] === null || h.rows[seat].hit) { assert.equal(m, null); continue; }
      seen[m.why] = (seen[m.why] || 0) + 1; const c = h.options[m.no].card;
      if (!seat) { assert.equal(m.why, 'guess'); continue; }
      const a = slowFit(c, h.line, TASTE[seat]), b = slowFit(ans, h.line, TASTE[seat]);
      if (m.why === 'kin') { assert(near(a, b)); assert(kin(c, h.line).length > kin(ans, h.line).length); assert(!L.obj.concat(L.act, L.mood).includes(m.kin[1]) || m.kin[0] !== m.kin[1]); continue; }
      { const T = TASTE[seat], f = ['obj', 'act', 'mood'][T.indexOf(Math.max(...T))]; if (m.fav) { assert.equal(m.fav, f); const g = setIoU(D.cardById[c].tags[f], L[f]) - setIoU(D.cardById[ans].tags[f], L[f]); assert.equal(m.lead, Math.abs(g) < 1e-9 ? 0 : Math.sign(g)); } }
      if (m.why === 'tie' || m.why === 'blank') { assert(near(a, b)); assert.equal(m.why === 'blank', a === 0); continue; }
      assert(a > b); assert(m.shared.length);
      for (const [id, list] of [[c, m.shared], [ans, m.other]]) assert.deepEqual(list, L[m.kind].filter((x) => D.cardById[id].tags[m.kind].includes(x)));
      assert(setIoU(D.cardById[c].tags[m.kind], L[m.kind]) > setIoU(D.cardById[ans].tags[m.kind], L[m.kind]));
      assert.equal(m.why === 'more', m.shared.length > m.other.length);
    }
  }
  console.log('  错投原因：', JSON.stringify(seen));
});
test('另外两种读法：都配得上答案图，不重复原句', () => {
  for (let seed = 0; seed < 100; seed++) for (const h of playAll(seed).history) {
    const card = h.options.find((o) => o.author === h.speaker).card, two = D.ai.others(h);
    assert.equal(new Set([...two, h.line]).size, 3); for (const id of two) assert(D.lineById[id].cards.includes(card));
  }
});

test('全猜中的说明：只在全猜中时出现，诱饵是均衡权重下最像的一张', () => {
  let k = 0;
  for (let s = 0; s < 300; s++) for (const h of playAll(s).history) {
    const m = D.ai.explainAll(h); if (h.outcome !== 'all') { assert.equal(m, null); continue; } k++;
    const L = D.lineById[h.line].tags, hit = (o) => D.KINDS.flatMap((t) => L[t].filter((x) => D.cardById[o.card].tags[t].includes(x)));
    const ans = h.options.find((o) => o.author === h.speaker), f = (o) => slowFit(o.card, h.line, [4, 3, 3, 1, 1]);
    assert.deepEqual(m.answer, hit(ans)); assert(m.answer.length); assert.deepEqual(m.decoy, hit(h.options[m.no])); assert.notEqual(h.options[m.no], ans);
    for (const o of h.options) if (o !== ans) assert(f(o) <= f(h.options[m.no]) + 1e-9);
  }
  assert(k > 100);
});
test('均势：四席都按机器规则代打，胜率都在 21% 到 29.5% 之间', () => {
  const N = 2000, win = [0, 0, 0, 0];
  for (let s = 0; s < N; s++) { const g = playAll(s + 5000), m = Math.max(...g.scores), w = g.scores.filter((x) => x === m).length; g.scores.forEach((x, i) => { if (x === m) win[i] += 1 / w / N; }); }
  console.log('  胜率：', win.map((x) => (x * 100).toFixed(1) + '%').join(' ')); for (const x of win) assert(x > 0.21 && x < 0.295);
});
test('主题图卡：主题图够用时整局都是，不够才掺别的；同种子可复现，每步可存取，坏主题拒绝', () => {
  const E = D.engine;
  for (const [k, t] of Object.entries(D.THEMES)) {
    assert(t.ideas.every((x) => D.IDEAS.includes(x))); const own = D.CARDS.filter((c) => D.inTheme(k, c.id)).length; assert(own >= 28 && own < 96, k + own);
    for (const rounds of [4, 8]) for (let s = 0; s < 40; s++) {
      let g = newGame(s, 'x', 'solo', undefined, rounds, false, 'mid', k); assert.equal(g.theme, k); assert.deepEqual(g, newGame(s, 'x', 'solo', undefined, rounds, false, 'mid', k));
      assert.equal(new Set(g.hands.flat().concat(g.deck)).size, 96); const need = 12 + 4 * rounds, used = g.hands.flat().concat(g.deck).slice(0, need); assert.equal(used.filter((c) => D.inTheme(k, c)).length, Math.min(need, own));
      if (s < 4) { while (g.phase !== 'over') { assert.deepEqual(E.restore(JSON.parse(JSON.stringify(g))), g); g = g.phase === 'reveal' ? ok(g, 'next') : D.ai.step(g, pending(g)[0]); } assert(g.history.flatMap((h) => h.options.map((o) => o.card)).every((c) => used.includes(c))); }
    }
  }
  assert.deepEqual(newGame(7, 'x', 'solo', undefined, 8, false, 'mid', ''), newGame(7, 'x')); assert.equal('theme' in newGame(7, 'x', 'solo', undefined, 8, false, 'mid', 'toString'), false);
  for (const bad of ['', 'toString', null, 1, ['grow']]) assert.equal(E.restore(Object.assign(newGame(7), { theme: bad })), null);
});
test('每日一梦：两千天都凑得出题，同一天结果相同；答案在寄信人看重的一组里唯一最多；三封由浅入深', () => {
  const Y = D.daily, at = [0, 0, 0, 0], day = (i) => new Date(Date.UTC(2026, 11, 31) + i * 864e5).toISOString().slice(0, 10), plain = [0, 0, 0]; let seen = [], repeat = 0, first = 0;
  assert.deepEqual(Y.pools().flat().sort(), D.LINES.map((l) => l.id).sort()); assert(Y.pools().every((x) => x.length === 48));
  for (let i = -5; i < 2000; i++) {
    const d = Y.of(day(i)); assert.equal(d.no, i + 1); assert.deepEqual(d, Y.of(day(i))); assert.deepEqual(d.letters.slice(1).map((x) => [x.from, x.kind, !!x.guest]), [[3, 'mood', false], [2, 'idea', true]]); assert(['obj', 'act'].includes(d.letters[0].kind)); first += d.letters[0].from === 1;
    if (new Set(d.letters.flatMap((x) => x.options)).size < 12) repeat++;
    d.letters.forEach((x, no) => {
      const l = D.lineById[x.line], a = x.options[x.answer], n = (c) => D.cardById[c].tags[x.kind].filter((y) => l.tags[x.kind].includes(y)).length, related = (c) => l.cards.includes(c) && !D.isLoose(c, x.line); at[x.answer]++;
      assert(related(a)); assert.equal(new Set(x.options).size, 4); assert.equal(D.ai.NAME[x.kind], D.ai.favorite(x.from, x.guest));
      x.options.forEach((c, k) => { if (k === x.answer) return; assert(n(c) < n(a)); assert(no === 2 || !l.cards.includes(c)); assert(no || fit(c, x.line) < fit(a, x.line)); const w = Y.reason(x, k); assert(w.answer.length > w.picked.length); assert.equal(w.also, related(c)); });
      if (no === 2) assert(x.options.filter(related).length > 1, '第三封至少还有一张也说得通');
      const s = x.options.map((c) => fit(c, x.line)), m = Math.max(...s); if (s[x.answer] === m) plain[no] += 1 / s.filter((y) => y === m).length / 2005;
    });
    if (i >= 0) { if (i % 48 === 0) seen = []; const ls = d.letters.map((x) => x.line); assert(!ls.some((x) => seen.includes(x)), '四十八天内不重复用句'); seen.push(...ls); }
  }
  console.log('  只看总体相似，三封各猜中', plain.map((x) => (x * 100).toFixed(0) + '%').join(' ')); assert(plain[0] > 0.99 && plain[1] < 0.9 && plain[2] < plain[1] - 0.1);
  assert(first > 600 && first < 1400, first); assert(repeat < 200, repeat); for (const x of at) assert(x > 1300 && x < 1700, at.join());
});
test('机器出题的脾气：新手和普通先挑合自己脾气的图句，老手不露；说明只讲真对上的词，真人出题不说', () => {
  const rate = {};
  for (const level of ['easy', 'mid', 'hard']) for (const guest of [false, true]) {
    let n = 0, on = 0; for (let s = 0; s < 150; s++) {
      let g = newGame(s + 40, 'x', 'solo', undefined, 8, false, level, '', guest); while (g.phase !== 'over') g = g.phase === 'reveal' ? ok(g, 'next') : D.ai.step(g, pending(g)[0]);
      for (const h of g.history) {
        const v = D.ai.voice(h, 'solo', level, guest), a = h.options.find((o) => o.author === h.speaker).card; if (h.speaker === 0 || level === 'hard') { assert.equal(v, null); if (h.speaker === 0) continue; }
        const w = D.ai.voice(h, 'solo', 'mid', guest); n++; if (!w) continue; on++;
        assert.equal(D.ai.NAME[w.kind], D.ai.favorite(h.speaker, guest)); assert(w.tags.length && w.tags.every((x) => D.lineOf(h.line).tags[w.kind].includes(x) && D.cardById[a].tags[w.kind].includes(x)));
      }
    }
    rate[level + (guest ? '阿远' : '')] = on / n;
  }
  console.log('  合脾气的题：', Object.entries(rate).map(([k, x]) => k + ' ' + (x * 100).toFixed(0) + '%').join('，')); for (const k in rate) assert(k.startsWith('hard') ? rate[k] < 0.75 : rate[k] > 0.9, k);
});
test('每日一梦的记录：猜过不能改，刷新接着猜；连续天数断了重算，同一天和拨回日期都不重复累计；坏记录当空的', () => {
  const Y = D.daily, all = (day, r, right) => { const d = Y.of(day); r = Y.record(JSON.parse(JSON.stringify(r)), d); for (const x of d.letters) r = Y.record(JSON.parse(JSON.stringify(Y.choose(d, r, right ? x.answer : (x.answer + 1) % 4))), d); return r; };
  let r = all('2027-02-28', null, true); assert.deepEqual([r.run, r.days, r.right, r.picks.length], [1, 1, 3, 3]); const full = r;
  assert.equal(Y.choose(Y.of('2027-02-28'), r, 1), r); r = all('2027-02-28', r, false); assert.deepEqual(r, full, '猜完再猜不变');
  r = all('2027-03-01', r, false); assert.deepEqual([r.run, r.days, r.right], [2, 2, 3]); assert.equal(Y.streak(Y.of('2027-03-02'), r), 2); assert.equal(Y.streak(Y.of('2027-03-03'), r), 0);
  let back = all('2027-02-20', r, true); assert.deepEqual([back.run, back.days, back.right, back.last], [2, 2, 3, '2027-03-01'], '日期往回拨'); r = all('2027-03-05', r, true); assert.deepEqual([r.run, r.days, r.right], [1, 3, 6]);
  const d = Y.of('2027-03-05'), other = Y.record({ ...r, key: '旧题库' }, d); assert.deepEqual([other.picks.length, other.days], [0, 3]); let again = other; for (const k of [0, 0, 0]) again = Y.record(Y.choose(d, again, k), d); assert.deepEqual([again.picks.length, again.days, again.right], [3, 3, 6], '题库更新后重猜不重复累计');
  for (const bad of [null, 1, 'x', [], { day: d.day, key: r.key, picks: [9] }, { ...r, last: '2027-02-31' }, { ...r, run: -1 }, { ...r, picks: [0, 0, 0, 0] }]) assert.equal(Y.record(bad, d).picks.length, 0, JSON.stringify(bad));
  assert.equal(Y.choose(d, Y.record(null, d), 7).picks.length, 0);
});
test('发布：离线缓存清单与页面引用的文件、版本号逐一对应', () => {
  const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..'), read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  const used = [...read('index.html').matchAll(/(?:src|href)="((?:js|css)\/[^"]+)"/g)].map((m) => m[1]), sw = read('sw.js');
  const files = new Function('self', sw + ';return FILES')({ addEventListener() {} });
  assert.deepEqual(files.slice().sort(), ['./', ...used].sort()); for (const f of used) assert(fs.existsSync(path.join(root, f.split('?')[0])));
});
test('双人局：甲乙坐一、三席，机器不越权，误判说明不替真人猜动机', () => {
  for (let s = 0; s < 100; s++) {
    const g = playAll(s, null, 'duo'); assert.equal(g.mode, 'duo'); assert.equal(g.history.length, 8);
    for (const h of g.history) for (const i of [0, 2]) { const m = explain(h, i, 'duo'); if (m) assert.equal(m.why, 'guess'); }
  }
  assert.deepEqual(D.engine.seatsOf('duo').map((s) => s.kind), ['human', 'ai', 'human', 'ai']);
  let g = newGame(3, 'x', 'duo'); g = choose(g, 0, pick(g)); // 甲乙互相看不到暗选
  const [a, b] = g.hands[2].map((card) => choose(g, 2, { card })); for (const i of [0, 1, 3]) assert.deepEqual(viewFor(a, i), viewFor(b, i));
});
const { restore } = D.engine, copy = (x) => JSON.parse(JSON.stringify(x));
test('退役句：出现过的编号都还查得到，不再发出，机器也不会拿来出题', () => {
  const ids = D.LINES.concat(D.RETIRED).map((l) => l.id); assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids.map((x) => Number(x.slice(1))).sort((a, b) => a - b), Array.from({ length: 155 }, (_, i) => i + 1), '编号连续，换掉的句子要留存根');
  for (const l of D.RETIRED) { assert.equal(D.lineOf(l.id).text, l.text); for (const c of D.CARDS) { assert(!D.engine.fits('solo', c.id, l.id) && !D.engine.fits('duo', c.id, l.id)); assert(!D.linesFor(c.id).includes(l)); } }
});
test('牵强的图句：名单都是真实关联，每张图至少还有三句给机器；评审里的两个例子已改', () => {
  let k = 0; for (const c of D.CARDS) { const l = D.linesFor(c.id), n = l.filter((x) => D.isLoose(c.id, x.id)).length; k += n; assert(l.length - n >= 3, c.id); }
  const src = require('fs').readFileSync(require('path').join(__dirname, '../js/data.js'), 'utf8').match(/LOOSE = '([^']+)'/)[1]; assert.equal(k, src.split(/[ ,]/).length, '名单里有不存在的图句');
  assert(!D.lineById.s38.cards.includes('c23')); // “这里的冬天，不收门票”不再配手风琴
  const L = 'w:拿星光换一个好梦'; assert.deepEqual(D.lineOf(L).tags, { obj: ['星'], act: ['卖', '睡'], mood: [], idea: ['做梦'], hue: [] });
  for (const w of TASTE.slice(1)) assert(fit('c02', L, w) > fit('c13', L, w)); // 该投月亮摊，不该投星河茶壶
});
test('旧存档：本轮或往轮用了退役句、改过关联的句子，都能接着玩到终局', () => {
  for (const mode of ['solo', 'duo']) for (const line of ['s47', 's50', 's07', 's26']) for (const phase of ['submit', 'vote', 'reveal', 'later']) {
    let g = newGame(8, 'x', mode); g = D.ai.step(g, 0); while (g.phase !== (phase === 'later' ? 'reveal' : phase)) g = D.ai.step(g, pending(g)[0]);
    const x = copy(g); x.line = line; if (x.history[0]) x.history[0].line = line;
    let r = restore(x); assert(r, mode + line + phase); if (phase === 'later') r = restore(copy(ok(r, 'next')));
    while (r.phase !== 'over') { if (r.phase === 'reveal') for (const h of r.history) { D.ai.others(h); D.ai.explainAll(h); [0, 1, 2, 3].forEach((i) => explain(h, i, mode)); } r = r.phase === 'reveal' ? ok(r, 'next') : D.ai.step(r, pending(r)[0]); }
    assert.equal(r.history[0].line, line); assert(restore(copy(r)));
  }
  const g = { ...newGame(8, 'x'), line: null }, d = { ...copy(g), drafts: [{ card: g.hands[0][0], line: 's47' }, null, null, null] }; assert.equal(restore(d).drafts[0], null); // 还没寄出的退役句草稿丢掉
});
test('快速局：四轮各出题一次，用 28 图，每一步可存取；局长只认四轮和八轮', () => {
  for (const mode of ['solo', 'duo']) for (let s = 0; s < 40; s++) {
    const g = playAll(s, (x) => assert.deepEqual(restore(copy(x)), x), mode, 4);
    assert.deepEqual(g.history.map((h) => h.speaker), [0, 1, 2, 3]); assert.equal(g.deck.length, 68); assert(g.hands.every((h) => h.length === 3));
    assert.equal(D.engine.bond(g.history, 0, 2).asked, 2);
  }
  for (const n of [undefined, 0, 5, '4', 99]) assert.equal(newGame(1, 'x', 'solo', undefined, n).rounds, 8);
  const x = copy(newGame(1)); x.rounds = 6; assert.equal(restore(x), null);
});
test('旧存档：图库还是 48、56、64、72、80、88 张时开的局，每一步都读得回来，接着玩也只用当时的图', () => {
  for (const size of [48, 56, 64, 72, 80, 88]) {
    const more = D.CARDS.splice(size), saves = []; let end;
    try { for (const mode of ['solo', 'duo']) for (let s = 0; s < 40; s++) end = playAll(s, (x) => saves.push(copy(x)), mode); } finally { D.CARDS.push(...more); }
    for (const x of saves) assert.deepEqual(restore(copy(x)), x); assert.equal(end.deck.length, size - 44);
    let g = restore(copy(saves[0])); while (g.phase !== 'over') g = g.phase === 'reveal' ? ok(g, 'next') : D.ai.step(g, pending(g)[0]);
    assert(g.history.every((h) => h.options.every((o) => Number(o.card.slice(1)) <= size)));
    const bad = copy(saves[0]); bad.deck[0] = 'c' + (size + 1); assert.equal(restore(bad), null);
  }
});
test('读法标签：每句恰好一种，每张图的六句至少有三种；不进席位视图，也不影响机器', () => {
  const all = Object.values(D.STYLES).flatMap((x) => x.split(' ')).map((x) => 's' + x);
  assert.deepEqual(all.slice().sort(), D.LINES.map((l) => l.id).sort());
  for (const c of D.CARDS) assert(new Set(D.linesFor(c.id).map((l) => D.styleOf(l.id))).size >= 3, c.id);
  const g = toVote(3); for (const i of [0, 1, 2, 3]) for (const k of Object.keys(D.STYLES)) assert(!JSON.stringify(viewFor(g, i)).includes(k));
  assert.equal(D.styleOf('s47'), ''); assert.equal(D.styleOf('w:灯'), '');
});
test('图片折行：不丢字、不超宽，标点不落在行首', () => {
  const width = (s) => Array.from(s).length;
  for (const text of [...D.LINES.map((l) => l.text), '长'.repeat(20), '一二三四五六七八九十，甲乙丙丁戊己庚辛壬', '，，，，，，，，，，，，，，', 'a😀b😀c😀d😀e😀f😀g😀h😀']) for (const max of [8, 12, 16]) {
    const rows = D.wrap(`「${text}」`, width, max); assert.equal(rows.join(''), `「${text}」`); // 标点可略微悬出行尾
    for (const r of rows) assert(width(r.replace(/[，。？！、；：”’」）…]+$/, '')) <= max, r); for (const r of rows.slice(1)) if (!/^，+/.test(text)) assert(!/^[，」]/.test(r), rows.join('|'));
  }
});
test('阿灯和石头：同一轮投同一张的比例不超过 43%', () => {
  let same = 0, all = 0; for (let s = 0; s < 1000; s++) for (const h of playAll(s).history) if (h.speaker % 2 === 0) { all++; if (h.votes[1] === h.votes[3]) same++; }
  console.log('  同投：', (same / all * 100).toFixed(1) + '%'); assert(same / all < 0.43);
});
test('谁懂谁：每一次猜中和骗票都能在记录里对上，两席对调结果对称', () => {
  for (let s = 0; s < 100; s++) { const H = playAll(s, null, 'duo').history; for (const [a, b] of [[0, 1], [0, 2], [0, 3], [1, 2]]) {
    const r = D.engine.bond(H, a, b), q = D.engine.bond(H, b, a); assert.deepEqual([q.ab, q.ba], [r.ba, r.ab]); assert.equal(r.asked, 4);
    let read = 0, fooled = 0; for (const h of H) { if (h.speaker === a && h.rows[b].hit) read++; if (h.speaker !== a && h.speaker !== b && h.options[h.votes[b]].author === a) fooled++; }
    assert.equal(r.ab.read, read); assert.equal(r.ab.fooled, fooled); } }
});
test('自写句：单人局至少一个词和图沾边，双人局不限；格式不对或重复就拒绝，机器只读字面标签', () => {
  const W = 'w:月亮替我们等外婆回家', far = (n) => newGame(n).hands[0].find((c) => !D.engine.touches(c, D.lineOf(W)).length), seed = [...Array(99).keys()].find(far), d = newGame(seed, 'x', 'duo'), s = newGame(seed, 'x'), card = d.hands[0].find((c) => !D.engine.touches(c, D.lineOf(W)).length), near = D.CARDS.find((c) => c.tags.obj.includes('月')).id, put = (g, line) => act(g, A(g, 'draft', { card, line }));
  assert(card && put(d, W).ok); assert.equal(put(s, W).error, 'line-mismatch'); assert.equal(put(s, 'w:星期二').error, 'line-mismatch');
  { // 单人局：换上一张沾边的图就能用，整轮可走完、可存取
    let g = { ...s, hands: s.hands.map((h, i) => h.map((c) => (c === near ? card : i === 0 && c === card ? near : c))), deck: s.deck.map((c) => (c === near ? card : c)) };
    g = choose(g, 0, { card: near, line: W }); while (g.phase !== 'reveal') { g = D.ai.step(g, pending(g)[0]); assert.deepEqual(restore(copy(g)), g); }
    const x = copy(g); x.line = x.history[0].line = 'w:星期二'; assert.equal(restore(x), null); assert.equal(D.ai.others(g.history[0]).length, 2);
  }
  for (const bad of ['w:', 'w: 前空格', 'w:两  空格', 'w:换\n行', 'w:' + '长'.repeat(21), 'constructor', 7, null]) assert.equal(put(d, bad).error, 'line-mismatch', String(bad));
  assert(put(d, 'w:' + '长'.repeat(20)).ok); assert(put(d, 'w:<b>&"').ok);
  assert.deepEqual(D.lineOf(W).tags, { obj: ['月', '楼'], act: ['等', '归'], mood: ['怀念'], idea: ['童年', '安家'], hue: [] });
  assert.deepEqual(D.lineOf('w:星期二').tags, { obj: [], act: [], mood: [], idea: [], hue: [] });
  for (const text of [W, 'w:星期二']) { // 完整走一轮，每步可存取；机器动作不随出题人的暗图改变
    let g = choose(d, 0, { card, line: text }); const alt = choose(d, 0, { card: d.hands[0].find((c) => c !== card), line: text });
    assert.deepEqual(decide(viewFor(g, 1), 5), decide(viewFor(alt, 1), 5));
    while (g.phase !== 'reveal') { g = D.ai.step(g, pending(g)[0]); assert.deepEqual(restore(copy(g)), g); }
    for (const i of [1, 3]) { const m = explain(g.history[0], i, 'duo'); if (m && text === 'w:星期二') assert.equal(m.why, 'blank'); }
    if (text !== W) assert.equal(restore({ ...copy(g), mode: 'solo' }), null);
    g = { ...ok(g, 'next'), speaker: 0 }; assert.equal(act(g, A(g, 'draft', { card: g.hands[0][0], line: text })).error, 'line-used');
  }
});
test('合作局：计分与对战局完全相同，两队合计对得上，每步可存取；自写句至少一个词沾边', () => {
  const E = D.engine, run = (team) => { let g = newGame(12, 'x', 'duo', undefined, 8, team); const all = [g]; while (g.phase !== 'over') { g = g.phase === 'reveal' ? ok(g, 'next') : D.ai.step(g, pending(g)[0]); all.push(g); } return all; };
  const a = run(true), b = run(false); assert.equal(a.length, b.length);
  a.forEach((g, i) => { const { team, ...rest } = g; assert.equal(team, true); assert.deepEqual(rest, b[i]); assert.deepEqual(restore(copy(g)), g); assert(!('team' in b[i])); });
  const s = a.at(-1).scores; assert.deepEqual(E.sides(s), [s[0] + s[2], s[1] + s[3]]);
  assert(!('team' in newGame(1, 'x', 'solo', undefined, 8, true))); // 单人局没有合作
  const g = newGame(12, 'x', 'duo', undefined, 8, true), card = g.hands[0][0], word = D.cardById[card].tags.obj[0], put = (line) => act(g, A(g, 'draft', { card, line }));
  assert.equal(put('w:星期二').error, 'line-mismatch'); assert(put('w:还记得那' + word).ok);
  const x = copy(run(true)[4]); for (const bad of [false, 1, 'a', null]) assert.equal(restore({ ...copy(x), team: bad }), null); assert.equal(restore({ ...copy(newGame(1)), team: true }), null);
  let r = choose(newGame(12, 'x', 'duo'), 0, { card, line: 'w:星期二' }); assert(restore(copy(r))); assert.equal(restore({ ...copy(r), team: true }), null);
});
test('三人局、四人局：真人席不由机器代打，每步可存取，自写句不限，称呼不重', () => {
  const E = D.engine, kinds = (m) => E.seatsOf(m).map((s) => s.kind).join();
  assert.equal(kinds('trio'), 'human,ai,human,human'); assert.equal(kinds('quad'), 'human,human,human,human');
  assert.deepEqual(E.cleanNames(['同', '同', '丙', ''], 4), ['甲', '乙', '丙', '丁']); assert.deepEqual(E.cleanNames(['乙', '', '甲', '阿灯'], 4), ['乙', '丙', '甲', '丁']);
  for (const mode of ['trio', 'quad']) {
    const n = E.PEOPLE[mode], names = ['小明', '阿芳', '老王', '外婆'].slice(0, n), g0 = newGame(3, 'x', mode, names);
    assert.deepEqual(E.seatsOf(mode, g0.names).filter((s) => s.kind === 'human').map((s) => s.name), names); assert.deepEqual(restore(copy(g0)), g0);
    assert(act(g0, A(g0, 'draft', { card: g0.hands[0][0], line: 'w:星期二' })).ok);
    assert.equal(newGame(3, 'x', mode, names, 4, true).team, undefined); assert.equal(restore({ ...copy(g0), team: true }), null);
    for (let s = 0; s < 40; s++) for (const rounds of [4, 8]) { const end = playAll(s, (g) => assert.deepEqual(restore(copy(g)), g), mode, rounds); assert.equal(end.history.length, rounds);
      const { guess, lure } = E.honours(end.history), hits = [0, 1, 2, 3].map((i) => end.history.filter((h) => h.rows[i].hit).length); assert.equal(guess.n, Math.max(...hits)); for (const i of guess.who) assert.equal(hits[i], guess.n);
      assert.equal(lure.n, Math.max(...[0, 1, 2, 3].map((i) => end.history.reduce((t, h) => t + h.rows[i].lure, 0)))); }
  }
  assert.deepEqual(E.honours([]), { guess: { n: 0, who: [] }, lure: { n: 0, who: [] } }); assert.equal(newGame(1, 'x', 'constructor').mode, 'solo'); assert.equal(restore({ ...copy(newGame(1)), mode: 'constructor' }), null);
});
test('传机顺序：交图顺着坐次，投票倒着传回，正拿着的人优先；四人局每轮六次且都递给邻座', () => {
  const E = D.engine;
  for (const [mode, per] of [['duo', [2, 3, 2, 3]], ['trio', [4, 5, 4, 4]], ['quad', [6, 6, 6, 6]]]) {
    let g = newGame(9, 'x', mode, undefined, 4); const passes = [0, 0, 0, 0]; let me = null, last = null;
    while (g.phase !== 'over') {
      if (g.phase === 'reveal') { if (mode === 'quad') assert.equal(me, (g.speaker + 1) % 4, '最后拿着手机的就是下一轮出题人'); last = me; me = null; g = ok(g, 'next'); continue; }
      const ai = pending(g).find((i) => E.seatsOf(mode)[i].kind === 'ai'); if (ai !== undefined) { g = D.ai.step(g, ai); continue; }
      const to = E.nextHuman(g, me); assert(pending(g).includes(to));
      if (to !== me) { passes[g.round - 1]++; const from = me === null ? last : me; if (mode === 'quad' && from !== null) assert([0, 1, 3].includes((to - from + 4) % 4), '隔座递手机'); }
      me = to; g = D.ai.step(g, to);
    }
    assert.deepEqual(passes, per, mode);
  }
});
test('交接页的步骤：说要做几步、做完给谁，与实际传机逐次一致；一起指时四人局每轮四次、三人局三次', () => {
  const E = D.engine;
  for (const [mode, table, most] of [['duo', false, 3], ['trio', false, 5], ['quad', false, 6], ['trio', true, 3], ['quad', true, 4]]) for (let seed = 0; seed < 12; seed++) {
    let g = newGame(seed, 'x', mode, undefined, 4), me = null, plan = null, did = [], times = 0;
    const check = (to) => { if (plan) { assert.deepEqual(did, plan.steps, mode); assert.equal(plan.then, to, mode); } plan = null; did = []; me = null; };
    while (g.phase !== 'over') {
      if (g.phase === 'reveal') { check(null); assert(times <= most && times >= most - (mode === 'quad' ? 0 : 1), `${mode} ${times}`); times = 0; g = ok(g, 'next'); continue; }
      const ai = pending(g).find((i) => E.seatsOf(mode)[i].kind === 'ai'); if (ai !== undefined) { g = D.ai.step(g, ai); continue; }
      if (table && g.phase === 'vote') { if (plan) { assert.equal(plan.then, 'table'); assert.deepEqual(did, plan.steps); plan = null; did = []; me = null; } g = D.ai.step(g, pending(g)[0]); continue; }
      const to = E.nextHuman(g, me); if (to !== me) { check(to); me = to; plan = E.stint(g, to, table); times++; }
      did.push(g.phase); g = D.ai.step(g, to);
    }
  }
});
test('想到两处：两张图确实是两人各自认准的，共同标签属实，先取最不像的；每轮至多一对，不拿机器之间的分歧凑数', () => {
  const seen = { meant: 0, saw: 0 };
  for (const mode of ['solo', 'duo', 'trio', 'quad']) for (let seed = 0; seed < 40; seed++) {
    const g = playAll(seed, null, mode), t = D.engine.seatsOf(mode), l = D.bonds.apart(g, 8), pickOf = (h, i) => h.options.find((o, k) => (i === h.speaker ? o.author === i : h.votes[i] === k)).card;
    assert.equal(new Set(l.map((x) => x.round)).size, l.length); assert.deepEqual(D.bonds.apart(g), l.slice(0, 2));
    l.forEach((x, k) => {
      const h = g.history[x.round - 1], [p, q] = x.cards; seen[x.kind]++; assert.notEqual(p, q); assert.equal(x.line, h.line); assert.deepEqual(x.cards, [pickOf(h, x.a), pickOf(h, x.b)]);
      if (x.kind === 'meant') assert.equal(x.a, h.speaker); else { assert.equal(t[h.speaker].kind, 'ai'); assert.notEqual(mode, 'solo'); }
      assert(mode === 'solo' ? x.a === 0 || x.b === 0 : t[x.a].kind === 'human' && t[x.b].kind === 'human');
      assert.deepEqual(x.common, D.tagsOf(D.cardById[p]).filter((y) => D.tagsOf(D.cardById[q]).includes(y))); if (k) assert(x.common.length >= l[k - 1].common.length);
    });
  }
  assert(seen.meant > 100 && seen.saw > 20, JSON.stringify(seen)); assert.deepEqual(D.bonds.apart(newGame(1)), []);
});
test('机器水平：三档各按自己的办法交图、投票；存档只认三档，旧存档算普通；看不到的信息不影响动作', () => {
  const E = D.engine, run = (seed, level, mode, watch) => { let g = newGame(seed, 'x', mode, undefined, 8, false, level); while (g.phase !== 'over') { if (watch) watch(g); g = g.phase === 'reveal' ? ok(g, 'next') : D.ai.step(g, pending(g)[0]); } return g; };
  assert.deepEqual(newGame(5, 'x', 'solo', undefined, 8, false, 'mid'), newGame(5, 'x')); for (const x of [undefined, 'zz', 1]) assert(!('level' in newGame(5, 'x', 'solo', undefined, 8, false, x)));
  for (const x of ['mid', 'zz', '', null, 1]) assert.equal(restore({ ...copy(newGame(5)), level: x }), null, String(x));
  const T = D.KINDS, why = { easy: {}, hard: {} };
  for (const level of ['easy', 'hard']) for (const mode of ['solo', 'duo']) for (let s = 0; s < 80; s++) {
    const L = D.ai.LEVELS[level], end = run(s, level, mode, (g) => {
      assert.deepEqual(restore(copy(g)), g); if (g.phase !== 'submit' && g.phase !== 'vote') return;
      for (const seat of pending(g).filter((i) => E.seatsOf(mode)[i].kind === 'ai')) {
        const v = viewFor(g, seat), d = decide(v, seedFor(g, seat)), vote = g.phase === 'vote', bot = E.seatsOf(mode)[g.speaker].kind === 'ai', line = D.lineOf(v.publicLine).tags;
        const f = (c) => T.reduce((n, k, i) => { const a = D.cardById[c].tags[k], hit = line[k].filter((x) => a.includes(x)).length; return n + (line[k].length ? L.taste[seat][i] * (level === 'hard' ? hit / line[k].length : setIoU(a, line[k])) : 0); }, 0);
        let pool = vote ? v.options.filter((o) => !o.mine).map((o) => o.card) : v.hand; if (vote && level === 'hard' && bot) { const calm = pool.filter((c) => percentile(c, v.publicLine) <= 0.94); if (calm.length) pool = calm; }
        const got = vote ? v.options[d.no].card : d.card; assert(pool.includes(got)); for (const c of pool) assert(f(c) <= f(got) + 1e-9);
        if (vote) { const [x, y] = [0, 1, 2, 3].filter((i) => i !== seat && i !== g.speaker), sw = (i) => (i === x ? y : i === y ? x : i), h = { ...g, order: g.order.map(sw), subs: g.subs.map((_, i) => g.subs[sw(i)]) }; assert.deepEqual(decide(viewFor(h, seat), seedFor(h, seat)), d); }
      }
    });
    for (const h of end.history) for (const seat of [1, 3]) {
      const m = explain(h, seat, mode, level); if (h.votes[seat] === null || h.rows[seat].hit) { assert.equal(m, null); continue; } why[level][m.why] = (why[level][m.why] || 0) + 1;
      const ans = h.options.find((o) => o.author === h.speaker).card; if (m.why === 'wary') { assert(level === 'hard' && percentile(ans, h.line) > 0.94 && E.seatsOf(mode)[h.speaker].kind === 'ai'); continue; }
      if (level === 'easy') { assert.notEqual(m.why, 'kin'); if (m.kind) assert.equal(m.kind, m.fav); else assert(m.only); } else assert.notEqual(m.why, 'purer');
      if (m.why === 'more') assert(m.shared.length > m.other.length);
    }
  }
  { // 机器出的题偏偏贴得过分（自己手里没有更合适的）：老手会避开它，说明里要讲清楚；人出的题不避
    const line = 's03', by = D.CARDS.map((c) => c.id).sort((a, b) => percentile(b, line) - percentile(a, line)), ans = by[0], rest = by.slice(20, 23); assert(percentile(ans, line) > 0.94 && percentile(rest[0], line) <= 0.94);
    const options = [ans, ...rest].map((card, i) => ({ card, author: [1, 0, 2, 3][i] })), view = { phase: 'vote', mode: 'solo', level: 'hard', seat: 3, speaker: 1, publicLine: line, options: options.map((o) => ({ card: o.card, mine: o.author === 3 })) };
    const no = decide(view, 5).no; assert.notEqual(no, 0); assert.equal(decide({ ...view, speaker: 0 }, 5).no, 0); assert.equal(decide({ ...view, level: undefined }, 5).no, 0);
    assert.equal(explain({ line, speaker: 1, votes: [0, null, 0, no], options }, 3, 'solo', 'hard').why, 'wary');
  }
  console.log('  错投原因：', JSON.stringify(why)); for (const i of [1, 2, 3]) for (const L of Object.values(D.ai.LEVELS)) assert.equal(T[L.taste[i].indexOf(Math.max(...L.taste[i]))], T[i - 1], '三档里各席最看重的一组不变');
});
test('机器水平：对着同一位“会读图的玩家”，新手最好赢，老手最难', () => {
  // 代理玩家：四成把握直接认出答案，否则投最贴题的；出题在自己能用的图句里随机挑
  const win = {}; for (const level of ['easy', 'mid', 'hard']) {
    let w = 0, rng = 9; const N = 500, roll = () => { const r = D.engine.nextRandom(rng); rng = r.state; return r.value; };
    for (let s = 0; s < N; s++) {
      let g = newGame(s + 300, 'x', 'solo', undefined, 8, false, level);
      while (g.phase !== 'over') {
        if (g.phase === 'reveal') { g = ok(g, 'next'); continue; } const i = pending(g)[0]; if (i) { g = D.ai.step(g, i); continue; }
        const v = viewFor(g, 0), used = v.history.map((h) => h.line); let x;
        if (g.phase === 'compose') { const p = v.hand.flatMap((card) => D.linesFor(card).filter((l) => !used.includes(l.id) && !D.isLoose(card, l.id)).map((l) => ({ card, line: l.id }))); x = p[Math.floor(roll() * p.length)]; }
        else if (g.phase === 'submit') x = { card: v.hand.slice().sort((a, b) => fit(b, v.publicLine) - fit(a, v.publicLine))[0] };
        else x = { no: roll() < 0.4 ? g.order.indexOf(g.speaker) : [0, 1, 2, 3].filter((n) => !v.options[n].mine).sort((a, b) => fit(v.options[b].card, v.publicLine) - fit(v.options[a].card, v.publicLine))[0] };
        g = choose(g, 0, x);
      }
      const m = Math.max(...g.scores); if (g.scores[0] === m) w += 1 / g.scores.filter((x) => x === m).length;
    }
    win[level] = w / N;
  }
  console.log('  代理玩家胜率：', JSON.stringify(win)); assert(win.easy > win.mid + 0.1 && win.mid > win.hard + 0.1);
});
test('寓意：图和句都标了，用词在表内；断桥那张图因此能对上“差一步，就抱到了”；自写句也读得出', () => {
  for (const x of [...D.CARDS, ...D.LINES]) { const i = x.tags.idea; assert(i.length >= 1 && i.length <= 3 && new Set(i).size === i.length, x.id); for (const t of i) assert(D.IDEAS.includes(t), x.id + t); }
  for (const l of D.RETIRED) assert.deepEqual(l.tags.idea, []);
  assert(D.cardById.c54.tags.idea.includes('隔开') && D.lineById.s73.tags.idea.includes('隔开'));
  assert.deepEqual(D.lineOf('w:毕业那天的合影').tags.idea, ['离别']); assert.deepEqual(D.lineOf('w:我和我的影子').tags.idea, ['自己']);
  // 只看寓意，在答案和三张随机图里认答案，要明显好过瞎猜的四分之一
  let p = 0, m = 0; for (const l of D.LINES) for (const id of l.cards) { const f = (c) => fit(c, l.id, [0, 0, 0, 1, 0]), a = f(id), o = D.CARDS.filter((c) => !l.cards.includes(c.id)), L = o.filter((c) => f(c.id) < a).length / o.length, E = o.filter((c) => f(c.id) === a).length / o.length; p += L ** 3 + 1.5 * L * L * E + L * E * E + E ** 3 / 4; m++; }
  console.log('  只看寓意的四选一：', (p / m * 100).toFixed(1) + '%'); assert(p / m > 0.4);
});
test('颜色：每图标一两种，句子只标用得上的，用词在表内；自写句读得出颜色，字面撞上的不算；颜色能左右投票，说明也讲得出', () => {
  for (const c of D.CARDS) assert(c.tags.hue.length >= 1 && c.tags.hue.length <= 2 && c.tags.hue.every((x) => D.HUES.includes(x)), c.id);
  for (const l of [...D.LINES, ...D.RETIRED]) assert(l.tags.hue.length <= 2 && l.tags.hue.every((x) => D.HUES.includes(x)), l.id); for (const h of D.HUES) assert(D.CARDS.some((c) => c.tags.hue.includes(h)), h);
  const hue = (t) => D.lineOf('w:' + t).tags.hue; assert.deepEqual(hue('满街都是灰的，只有你是红的'), ['灰', '红']); for (const t of ['大白天', '我明白了', '面粉', '灰心', '潦草']) assert.deepEqual(hue(t), [], t);
  const W = 'w:红色的那个', v = { phase: 'vote', mode: 'duo', seat: 3, speaker: 0, publicLine: W, history: [], hand: [], options: ['c83', 'c80', 'c34', 'c62'].map((card, i) => ({ card, mine: i === 3 })) };
  for (const seat of [1, 3]) for (let s = 0; s < 20; s++) assert.equal(decide({ ...v, seat }, s).no, 0); assert.equal(decide({ ...v, level: 'hard' }, 1).no, 0);
  const h = { speaker: 0, line: W, votes: [null, 0, 1, 0], options: [{ card: 'c83', author: 2 }, { card: 'c34', author: 0 }, { card: 'c80', author: 1 }, { card: 'c62', author: 3 }] };
  for (const seat of [1, 3]) { const m = explain(h, seat, 'duo'); assert.equal(m.why, 'more'); assert.equal(m.kind, 'hue'); assert.deepEqual([m.shared, m.other, m.lead], [['红'], [], 0]); }
});
test('老手遇到只读得出一个词的句子：都挑这个词最显眼的一张，说明讲得出；普通、新手和多个词的句子不变；只写一个词占不到便宜', () => {
  const E = D.engine, mk = (line, cards, seat, level = 'hard') => ({ phase: 'vote', mode: 'solo', level, seat, speaker: 0, publicLine: line, options: cards.map((card, i) => ({ card, mine: i === seat })) });
  let focus = 0, split = 0;
  for (const word of ['重逢', '期待', '温柔', '神秘', '红', '船']) {
    const line = 'w:' + word, tags = D.lineOf(line).tags, k = D.KINDS.find((q) => tags[q].length), x = tags[k][0]; assert.equal(D.KINDS.reduce((n, q) => n + tags[q].length, 0), 1, word);
    const has = D.CARDS.filter((c) => c.tags[k].includes(x)).map((c) => c.id), key = (id) => { const t = D.cardById[id].tags; return [t[k].length, D.KINDS.reduce((n, q) => n + t[q].length, 0), t[k].indexOf(x)]; }, before = (a, b) => { const p = key(a), q = key(b); for (let i = 0; i < 3; i++) if (p[i] !== q[i]) return p[i] < q[i]; return false; };
    for (let s = 0; s < 40; s++) {
      const cards = E.shuffle(has, s).list.slice(0, 4); if (cards.length < 4) continue; const mid = new Set();
      for (const seat of [1, 2, 3]) {
        const v = mk(line, cards, seat), got = cards[decide(v, s).no]; for (const c of cards) if (c !== cards[seat]) assert(!before(c, got), word);
        mid.add(cards[decide({ ...v, level: undefined }, s + seat).no]);
        const h = { line, speaker: 0, votes: [null, 0, 0, 0].map((n, i) => (i ? decide(mk(line, cards, i), s).no : null)), options: cards.map((card, author) => ({ card, author })) }, m = explain(h, seat, 'solo', 'hard');
        if (m) { assert(m.why === 'focus' ? before(got, cards[0]) && m.word === x : m.why === 'tie' && !before(cards[0], got), m.why); if (m.why === 'focus') focus++; }
      }
      if (mid.size > 1) split++;
    }
  }
  assert(focus > 100 && split > 50);
  // 会投票的代打：全用题库句，或只写一个气氛词
  const rate = (one) => { let w = 0; const N = 700; for (let s = 0; s < N; s++) {
    let g = newGame(s * 13 + 3, 'x', 'solo', undefined, 8, false, 'hard', null, s % 2 === 0), k = 0;
    while (g.phase !== 'over') { if (g.phase === 'reveal') { g = ok(g, 'next'); continue; } const i = pending(g)[0]; if (i || g.phase !== 'compose' || !one) { g = D.ai.step(g, i); continue; }
      const p = g.hands[0].flatMap((card) => D.cardById[card].tags.mood.map((t) => ({ card, line: 'w:' + t }))).filter((q) => D.lineOf(q.line).tags.mood.length && !g.history.some((h) => h.line === q.line)); g = p.length ? choose(g, 0, p[(s + k++) % p.length]) : D.ai.step(g, 0); }
    const m = Math.max(...g.scores); if (g.scores[0] === m) w += 1 / g.scores.filter((x) => x === m).length; } return w / N; };
  const bank = rate(false), one = rate(true); console.log('  老手档胜率：题库句', (bank * 100).toFixed(1) + '%', '只写一个气氛词', (one * 100).toFixed(1) + '%'); assert(one < bank);
});
test('默契簿：逐局累计与回看记录一致，换座位也认得；同局、同牌重玩、单人局、没填称呼的不记；坏记录略过', () => {
  const B = D.bonds, end = (seed, mode, names, id = 'g' + seed) => { let g = newGame(seed, id, mode, names); while (g.phase !== 'over') g = g.phase === 'reveal' ? ok(g, 'next') : D.ai.step(g, pending(g)[0]); return g; };
  const g1 = end(1, 'duo', ['小明', '小红']), g2 = end(2, 'duo', ['小红', '小明']), g3 = end(3, 'quad', ['小明', '阿强', '小红', '丁']); let l = [];
  l = B.log(l, { ...g1, phase: 'reveal' }, '2026-12-31'); assert.deepEqual(l, []);
  for (const g of [g1, g1, g2, g3, end(1, 'duo', ['小明', '小红'], 'again')]) l = B.log(copy(l), g, '2026-12-31');
  const E = D.engine, p = B.find(l, '小红', '小明'), s = B.sum(p); assert.equal(p, B.find(l, '小明', '小红')); assert.equal(s.n, 3); assert.equal(s.asked, 12);
  assert.equal(s.ab[0], E.bond(g1.history, 0, 2).ab.read + E.bond(g2.history, 2, 0).ab.read + E.bond(g3.history, 0, 2).ab.read); assert.equal(s.read, [g1, g2, g3].reduce((n, g) => n + E.bond(g.history, 0, 2).read, 0));
  assert.equal(l.length, 3); assert(!JSON.stringify(l).includes('丁'));
  assert.deepEqual(B.log([], end(4, 'solo'), ''), []); assert.deepEqual(B.log([], end(4, 'duo', ['甲', '小红']), ''), []);
  assert.deepEqual(B.read(copy(l)), l); for (const bad of [null, 1, 'x', {}, [null], [{ a: '小明', b: '小明', games: p.games }], [{ a: '<b>', b: '小红', games: p.games }], [{ a: '小明', b: '小红', games: [{ ...p.games[0], ab: [3, 2] }] }], [{ a: '小明', b: '小红' }]]) assert.deepEqual(B.read(bad), []);
  let many = []; for (let i = 0; i < 60; i++) many = B.log(many, { ...g1, seed: 100 + i, gameId: 'm' + i }, ''); assert.equal(many[0].games.length, B.GAMES); assert.equal(many[0].games[0].id, 'm59');
  assert.match(B.verdict({ asked: 4, read: 4 }), /才刚开始/); assert.match(B.verdict({ asked: 12, read: 4 }), /差不多/); assert.match(B.verdict({ asked: 10, read: 5 }), /准得多/); assert.match(B.verdict({ asked: 10, read: 9 }), /同一处/);
});
test('怪字符：表情、标点、外文、相似字都不会让机器出错，认不出时每张图机会均等', () => {
  const T = ['😀😀', '？？？', '<script>', '__proto__', 'constructor', 'שלום', '𠮷野家', '\u0301e', '%00', '0', '……', 'ＡＢＣ', "';--", '&amp;'];
  for (const t of T) for (const level of ['easy', 'mid', 'hard']) {
    const line = 'w:' + D.cleanLine(t); let g = newGame(8, 'x', 'duo', undefined, 4, false, level); g = choose(g, 0, { card: g.hands[0][0], line });
    while (g.phase !== 'reveal') { g = D.ai.step(g, pending(g)[0]); assert.deepEqual(restore(copy(g)), g); }
    for (const i of [1, 2, 3]) { const m = explain(g.history[0], i, 'duo', level); if (m) assert(typeof m.why === 'string'); } D.ai.others(g.history[0]); D.ai.explainAll(g.history[0]);
  }
  const n = [0, 0, 0, 0], v = { phase: 'vote', mode: 'duo', seat: 1, speaker: 0, publicLine: 'w:？？？', options: ['c01', 'c02', 'c03', 'c04'].map((card, i) => ({ card, mine: i === 3 })) };
  for (let s = 0; s < 3000; s++) n[decide(v, D.engine.nextRandom(s * 7919).state).no]++; assert.equal(n[3], 0); for (const x of n.slice(0, 3)) assert(x > 850 && x < 1150, n.join());
});
test('计分边界：全猜中、全猜错、一张诱饵骗三票、终局平分；重复确认最后一票只结算一次', () => {
  assert.deepEqual(score(0, [null, 0, 0, 0]).rows.map((r) => r.total), [0, 2, 2, 2]);
  assert.deepEqual(score(0, [null, 2, 1, 1]).rows.map((r) => r.total), [0, 4, 3, 2]);
  assert.deepEqual(score(0, [null, 0, 1, 1]).rows.map((r) => r.total), [3, 5, 0, 0]);
  for (let s = 0; s < 30; s++) { let g = toVote(s); for (const i of [1, 2]) g = voteFor(g, i, 0); g = ok(g, 'draft', { seat: 3, no: g.order.indexOf(0) }); const a = A(g, 'lock', { seat: 3 }), r = act(g, a); assert(r.ok); assert.deepEqual(r.state.scores, [0, 2, 2, 2]); const q = act(r.state, a); assert(!q.ok); assert.equal(q.state, r.state); assert.equal(act(restore(copy(r.state)), a).ok, false); assert.equal(restore(copy(r.state)).history.length, 1); }
  let tie = 0; for (let s = 0; s < 200; s++) { const g = playAll(s), m = Math.max(...g.scores); if (g.scores.filter((x) => x === m).length > 1) { tie++; assert.deepEqual(restore(copy(g)), g); } } assert(tie > 5, String(tie));
});
test('记一句与本局瞬间：只留念不计分，可存取，坏内容拒绝；瞬间与逐轮记录对得上', () => {
  const E = D.engine; let g = newGame(4, 'x', 'duo'); assert.equal(act(g, A(g, 'say', { text: '好' })).error, 'wrong-phase'); while (g.phase !== 'reveal') g = D.ai.step(g, pending(g)[0]);
  const a = ok(g, 'say', { text: ' 我以为是<b>外婆家</b> 的灯 ' }); assert.equal(a.history[0].say, '我以为是<b>外婆家</b> 的灯'); assert.deepEqual(a.scores, g.scores); assert.deepEqual(restore(copy(a)), a);
  assert.deepEqual(ok(a, 'say', { text: '  ' }).history, g.history); assert.equal(act(g, A(g, 'say', { text: '长'.repeat(31) })).error, 'too-long'); assert.equal(act(g, A(g, 'say', { seat: 1, text: '好' })).error, 'wrong-seat');
  for (const bad of ['', ' 空', 7, null, '长'.repeat(31)]) { const x = copy(a); x.history[0].say = bad; assert.equal(restore(x), null, String(bad)); }
  assert.deepEqual(E.moments([]), { decoy: null, only: null });
  for (let s = 0; s < 200; s++) { const H = playAll(s).history, { decoy, only } = E.moments(H), top = Math.max(...H.flatMap((h) => h.rows.map((r) => r.lure)));
    if (top < 2) assert.equal(decoy, null); else { assert.equal(decoy.n, top); const h = H[decoy.round - 1]; assert.equal(h.rows[decoy.seat].lure, top); assert.equal(h.options.find((o) => o.author === decoy.seat).card, decoy.card); }
    const one = H.find((h) => h.hits === 1); if (!one) assert.equal(only, null); else { assert.equal(only.round, one.round); assert(one.rows[only.seat].hit); } }
});
test('题库更新前投的票：按今天的算式讲不通时直说，不编理由', () => {
  let k = 0; for (let s = 0; s < 40; s++) for (const h of playAll(s).history) for (const seat of [1, 2, 3].filter((i) => i !== h.speaker)) h.options.forEach((o, no) => {
    if (o.author === seat || o.author === h.speaker) return; const w = TASTE[seat], a = slowFit(o.card, h.line, w), b = slowFit(h.options.find((x) => x.author === h.speaker).card, h.line, w);
    const m = explain({ ...h, votes: h.votes.map((v, i) => (i === seat ? no : v)) }, seat); if (a < b - 1e-9) { k++; assert.equal(m.why, 'old'); } else assert.notEqual(m.why, 'old'); });
  assert(k > 100);
});
test('阿远：只在单人局替下小潮，存档认得，看不到的信息不影响他；说明与投票同一套权重，各席胜率不离谱', () => {
  const E = D.engine, mk = (s, lv, on = true) => newGame(s, 'x', 'solo', undefined, 8, false, lv, null, on), win = [0, 0, 0, 0], N = 5000; let why = 0;
  assert.equal(E.seatsOf('solo', null, true)[2].name, '阿远'); assert.equal(E.seatsOf('duo', ['甲', '乙'], true)[2].name, '乙'); assert.equal(newGame(1, 'x', 'duo', undefined, 8, false, 'mid', null, true).guest, undefined);
  assert.deepEqual(mk(5).hands, newGame(5).hands); assert.equal(E.restore({ ...copy(mk(5)), guest: 1 }), null); assert.equal(E.restore({ ...copy(newGame(5, 'x', 'duo')), guest: true }), null); assert.equal(D.ai.favorite(2, true), '寓意'); assert.equal(D.ai.favorite(2), '动作');
  for (const lv of ['easy', 'mid', 'hard']) for (let s = 0; s < 40; s++) {
    let g = mk(s, lv); while (g.phase !== 'over') { assert.deepEqual(E.restore(copy(g)), g);
      if (pending(g).includes(2) && g.phase !== 'compose') { const f = copy(g), v = (x) => D.ai.decide(viewFor(x, 2), 9), [a, b] = [0, 1, 3].filter((i) => f.subs[i] !== null || g.phase === 'submit'); [f.hands[a], f.hands[b]] = [f.hands[b], f.hands[a]]; if (g.phase === 'vote') f.order = f.order.map((i) => (i === a ? b : i === b ? a : i)), [f.subs[a], f.subs[b]] = [f.subs[b], f.subs[a]]; assert.deepEqual(v(f), v(g)); }
      g = g.phase === 'reveal' ? ok(g, 'next') : D.ai.step(g, pending(g)[0]); }
    for (const h of g.history) { const m = D.ai.explain(h, 2, 'solo', lv, true); if (m) { why++; assert.notEqual(m.why, 'old'); assert.notEqual(m.why, 'guess'); if (m.kind) assert(m.fav === 'idea'); } }
  }
  assert(why > 100);
  for (let s = 0; s < N; s++) { let g = mk(s * 7 + 1); while (g.phase !== 'over') g = g.phase === 'reveal' ? ok(g, 'next') : D.ai.step(g, pending(g)[0]); const m = Math.max(...g.scores), k = g.scores.filter((x) => x === m).length; g.scores.forEach((x, i) => { if (x === m) win[i] += 1 / k / N; }); }
  console.log("  有阿远时的胜率：", win.map((x) => (x * 100).toFixed(1) + "%").join(" ")); assert(win.every((x, i) => x > 0.2 && x < (i ? 0.3 : 0.32)), win.join()); // 第一席是代打的真人，略占便宜；调阿远的权重压不下来
});
test('同图异梦：人写的和机器挑的凑满四句，不重句、不用牵强的；换图、盖章、存取都对，旧点击和坏存档拒绝', () => {
  let weak = 0; const W = D.write, go = (b, type, x) => { const r = W.act(b, { type, seq: b.seq, ...x }); assert(r.ok, r.error); assert.deepEqual(W.restore(copy(r.book)), r.book); return r.book; }, no = (b, type, x) => { const r = W.act(b, { type, seq: b.seq, ...x }); assert.equal(r.ok, false); assert.equal(r.book, b); return r.error; };
  for (const [mode, people] of [['solo', 1], ['duo', 2], ['trio', 3], ['quad', 4]]) for (let s = 0; s < 80; s++) {
    let b = W.create(s, 'b', mode, undefined, s % 3 ? undefined : 'home'); assert.deepEqual(b, W.create(s, 'b', mode, undefined, s % 3 ? undefined : 'home')); if (s % 2) b = go(b, 'swap');
    while (b.phase !== 'over') {
      assert.equal(b.lines.filter((x) => x === null).length, people); assert.equal(no(b, 'open'), 'wrong-phase'); assert.equal(no(b, 'write', { text: '  ' }), 'bad-line'); assert.equal(no(b, 'write', { text: '长'.repeat(21) }), 'bad-line');
      for (let k = 0; k < people; k++) { assert.equal(W.fresh(b), k === 0); if (k) assert.equal(no(b, 'swap'), 'wrong-phase'); const seq = b.seq; b = go(b, 'draft', { text: '草稿' }); b = go(b, 'write', { text: `第${b.pages.length}张${k}` }); assert.equal(b.draft, ''); assert.equal(W.act(b, { type: 'write', seq, text: '旧' }).error, 'stale-seq'); }
      assert.equal(b.phase, 'guess'); assert.equal(no(b, 'gem', { no: 0 }), 'wrong-phase'); b = go(b, 'open'); b = go(b, 'gem', { no: 1 }); b = go(b, 'gem', { no: 1 }); assert.equal(b.pages.at(-1).gem, undefined); b = go(b, 'gem', { no: 2 }); assert.equal(no(b, 'gem', { no: 4 }), 'wrong-phase'); b = go(b, 'next');
    }
    const lines = b.pages.flatMap((p) => p.lines); assert.equal(b.pages.length, 3); assert.equal(new Set(b.pages.map((p) => p.card)).size, 3); assert.equal(new Set(lines).size, 12); { const at = b.pages.map((p) => p.order.indexOf(0)); assert(at[0] !== at[1] && at[1] !== at[2], '自己的句子不能连着两张在同一位置'); }
    for (const p of b.pages) p.lines.forEach((l) => { if (D.lineOf(l).cards) assert(D.lineOf(l).cards.includes(p.card) && !D.isLoose(p.card, l), p.card + l); });
    for (const p of b.pages) p.lines.forEach((l) => { if (D.lineOf(l).cards && percentile(p.card, l) < 0.6) weak++; }); 
  }
  assert(weak < 12, '对得勉强的句子只在没得选时出现：' + weak);
  assert(D.isLoose('c44', 's102')); assert(D.engine.touches('c28', D.lineOf('w:晚安，世界的另一端')).includes('隔开'));
  let b = W.create(1, 'b', 'quad'); for (const t of ['一样', '甲', '一样', '乙']) b = go(b, 'write', { text: t }); b = go(b, 'open'); assert.deepEqual(W.twins(b.pages[0]), [0, 2]);
  for (const bad of [null, {}, { ...copy(b), phase: 'x' }, { ...copy(b), order: [0, 0, 1, 2] }, { ...copy(b), at: 99 }, { ...copy(b), lines: [null, 's01', 's02', 's03'] }, { ...copy(b), pages: [] }, { ...copy(b), phase: 'over' }]) assert.equal(W.restore(bad), null);
  let c = W.create(1, 'b', 'solo'), n = 0; while (W.act(c, { type: 'swap', seq: c.seq }).ok) { c = W.act(c, { type: 'swap', seq: c.seq }).book; n++; } assert.equal(n, D.CARDS.length - 3); for (let i = 0; i < 3; i++) for (const [t, x] of [['write', { text: '好' + i }], ['open'], ['next']]) c = go(c, t, x); assert.equal(c.phase, 'over');
});
test('老手档的阿远：出题藏深一点，只看公开图库；别的席位、别的水平照旧；胜率不再垫底太多', () => {
  const mk = (s, lv, on) => newGame(s, 'x', 'solo', undefined, 8, false, lv, '', on), end = (g) => { while (g.phase !== 'over') g = g.phase === 'reveal' ? ok(g, 'next') : D.ai.step(g, pending(g)[0]); return g; };
  const depth = (lv, on, seat) => { let sum = 0, n = 0; for (let s = 0; s < 200; s++) for (const h of end(mk(s, lv, on)).history) if (h.speaker === seat) { sum += percentile(h.options.find((o) => o.author === seat).card, h.line); n++; } return sum / n; };
  const deep = depth('hard', true, 2), rest = [depth('hard', true, 1), depth('hard', true, 3), depth('hard', false, 2), depth('mid', true, 2)]; assert(rest.every((x) => x > deep + 0.05), deep + ' ' + rest);
  for (let s = 0; s < 200; s++) { let g = mk(s, 'hard', true); while (g.phase !== 'over' && !(g.phase === 'compose' && g.speaker === 2)) g = g.phase === 'reveal' ? ok(g, 'next') : D.ai.step(g, pending(g)[0]); const f = copy(g); [f.hands[0], f.hands[1]] = [f.hands[1], f.hands[0]]; f.deck.reverse(); assert.deepEqual(D.ai.decide(viewFor(f, 2), 5), D.ai.decide(viewFor(g, 2), 5)); }
  const N = 3000, win = [0, 0, 0, 0]; for (let s = 0; s < N; s++) { const g = end(mk(s + 9000, 'hard', true)), m = Math.max(...g.scores), k = g.scores.filter((x) => x === m).length; g.scores.forEach((x, i) => { if (x === m) win[i] += 1 / k / N; }); }
  console.log('  老手档有阿远时的胜率：', win.map((x) => (x * 100).toFixed(1) + '%').join(' ')); assert(win[2] > 0.19 && win.every((x) => x < 0.33), win.join());
});
test('纪念卡：没有想到两处时，改用对方接住的一句；一句也没接住就没有', () => {
  let some = 0; for (let s = 0; s < 80; s++) {
    const g = playAll(s, null, 'duo', 4), c = D.bonds.caught(g), hit = g.history.filter((h) => h.speaker % 2 === 0 && h.rows[2 - h.speaker].hit); assert.equal(!!c, hit.length > 0); if (!c) continue; some++;
    const h = g.history[c.round - 1]; assert(hit.includes(h)); assert.deepEqual([c.a, c.b, c.line], [h.speaker, 2 - h.speaker, h.line]); assert.equal(c.cards[0], h.options.find((o) => o.author === c.a).card); if (h.outcome === 'all') assert(hit.every((x) => x.outcome === 'all'));
  }
  assert(some > 20); assert.equal(D.bonds.caught(playAll(1, null, 'trio')), null); assert.equal(D.bonds.caught(newGame(1, 'x', 'duo')), null);
});
test('书架：写完的整本留着，新的在前、不重复、有上限；没写完的不收，坏的略过；没记图的旧册子也读得回来', () => {
  const W = D.write, go = (b, type, x) => { const r = W.act(b, { type, seq: b.seq, ...x }); assert(r.ok, r.error); return r.book; }, day = '2026-12-31';
  const whole = (s, mode, id) => { let b = W.create(s, id, mode, ['外婆', '小<b>', '丙', '丁']); while (b.phase !== 'over') b = b.phase === 'write' ? go(b, 'write', { text: '第' + b.pages.length + '张' + b.lines.filter(Boolean).length }) : b.phase === 'guess' ? go(b, 'open') : b.pages.at(-1).gem === undefined ? go(b, 'gem', { no: 0 }) : go(b, 'next'); return b; };
  let l = []; for (const [i, m] of ['solo', 'duo', 'trio', 'quad'].entries()) { const b = whole(i, m, 'b' + i); l = W.shelve(l, b, day); assert.deepEqual(l[0].pages, b.pages); assert.deepEqual(W.shelve(l, b, day), l); }
  assert.deepEqual(l.map((x) => x.id), ['b3', 'b2', 'b1', 'b0']); assert.equal(l[3].names, undefined); assert.equal(l[0].names.length, 4); assert.deepEqual(W.readShelf(copy(l)), l); assert.deepEqual(W.shelve(l, W.create(9, 'z', 'solo'), day), l);
  const broken = copy(l); broken[0].pages.pop(); broken[1].pages[0].card = 'c99'; broken[2].day = '<b>'; broken[3].pages[1].lines[0] = 's01'; assert.deepEqual(W.readShelf(broken).map((x) => [x.id, x.day]), [['b1', '']]); for (const x of [null, {}, 'x', [null, 1, {}]]) assert.deepEqual(W.readShelf(x), []);
  for (let i = 0; i < 25; i++) l = W.shelve(l, whole(i, 'solo', 'n' + i), day); assert.equal(l.length, W.SHELF); assert.equal(l[0].id, 'n24');
  let redo = 0; for (const theme of Object.keys(D.THEMES)) for (let s = 0; s < 30; s++) { // 上一版没记图：图对得上就原样，对不上就重发这一张
    const b = go(W.create(s, 'b', 'duo', undefined, theme), 'draft', { text: '草稿' }), old = copy(b); delete old.card; assert.deepEqual(W.restore(old), b);
    old.at++; const r = W.restore(old); assert.equal(r.draft, '草稿'); assert(r.lines.every((x) => !x || !D.lineOf(x).cards || D.lineOf(x).cards.includes(r.card))); redo += r.lines.join() !== b.lines.join();
  }
  assert(redo > 100, redo);
});
test('称呼与“最妙”章：清掉危险字符，只留念不计分', () => {
  const N = D.engine.cleanNames;
  assert.deepEqual(N(['<b>小明', '阿"芳']), ['b小明', '阿芳']); assert.deepEqual(N(['一二三四五', '']), ['一二三四', '乙']);
  for (const x of [undefined, ['', ''], ['同', '同']]) assert.deepEqual(N(x), ['甲', '乙']); assert.deepEqual(N(['阿灯', '甲']), ['乙', '甲']); assert.deepEqual(N(['乙', '石头']), ['乙', '甲']);
  let g = newGame(4, 'x', 'duo', ['小明', '阿芳']); assert.deepEqual(D.engine.seatsOf('duo', g.names).map((s) => s.name), ['小明', '阿灯', '阿芳', '石头']);
  assert.equal(act(g, A(g, 'gem', { no: 1 })).error, 'wrong-phase'); while (g.phase !== 'reveal') g = D.ai.step(g, pending(g)[0]);
  const a = ok(g, 'gem', { no: 1 }); assert.equal(a.history[0].gem, 1); assert.deepEqual(a.scores, g.scores); assert.deepEqual(restore(copy(a)), a);
  assert.deepEqual(ok(a, 'gem', { no: 1 }).history, g.history); assert.equal(act(g, A(g, 'gem', { no: 4 })).error, 'no-such-card'); assert.equal(act(g, A(g, 'gem', { seat: 1, no: 1 })).error, 'wrong-seat');
  const x = copy(a); x.history[0].gem = 9; assert.equal(restore(x), null);
  let s = newGame(4); while (s.phase !== 'reveal') s = D.ai.step(s, pending(s)[0]); s = ok(s, 'gem', { no: 1 }); assert.equal(s.history[0].gem, 1); assert.deepEqual(restore(copy(s)), s); // 单人局也能盖
});
test('每周梦境：同一周题目相同，周一换新，四周里四个主题各来一次、不连着；存档认得，坏的拒绝；只记第一次玩完的', () => {
  const K = D.weekly, day = (n) => new Date(Date.UTC(2026, 11, 28) + n * 86400000).toISOString().slice(0, 10);
  assert.deepEqual([K.of('2026-12-28').no, K.of('2027-01-03').week, K.of('2027-01-04').no, K.of('2026-12-27').no], [1, '2026-12-28', 2, 0]);
  for (let n = -400; n < 1500; n++) assert.deepEqual(K.of(day(n)), K.of(day(Math.floor(n / 7) * 7))); // 一周七天同一题
  const th = Array.from({ length: 400 }, (_, i) => K.of(day(i * 7)).theme); th.forEach((x, i) => { assert(!i || x !== th[i - 1], '主题连着 ' + i); if (i % 4 === 0) assert.equal(new Set(th.slice(i, i + 4)).size, 4); });
  assert.equal(new Set(Array.from({ length: 400 }, (_, i) => K.of(day(i * 7)).seed)).size, 400);
  const run = (w, id) => { let g = K.game(w, id); while (g.phase !== 'over') { assert.deepEqual(restore(copy(g)), g); g = g.phase === 'reveal' ? ok(g, 'next') : D.ai.step(g, pending(g)[0]); } return g; };
  let l = []; for (let i = 0; i < 6; i++) { const w = K.of(day(i * 7)), g = run(w, 'g' + i); assert.deepEqual(run(w, 'g' + i), g); assert.equal(g.rounds, 4); assert(g.history.flatMap((h) => h.options).every((o) => D.inTheme(w.theme, o.card)));
    assert.deepEqual(K.log(l, K.game(w, 'x')), l, '没玩完不记'); l = K.log(l, g); assert.equal(l.length, i + 1); assert.equal(l[0].score, g.scores[0]); assert.equal(l[0].place, 1 + g.scores.filter((n) => n > g.scores[0]).length); assert.deepEqual(K.log(l, { ...g, gameId: 'again' }), l, '第二次不改'); }
  assert.deepEqual(K.log(l, playAll(3)), l, '普通局不记'); assert.equal(K.streak(l, day(35)), 6); assert.equal(K.streak(l, day(42)), 6); assert.equal(K.streak(l, day(49)), 0); assert.equal(K.best(l), Math.max(...l.map((x) => x.score)));
  assert.deepEqual(K.read(copy(l)), l); assert.deepEqual(K.read([null, 1, { ...l[0], week: '2026-12-29' }, { ...l[0], theme: 'toString' }, { ...l[0], place: 5 }, { ...l[0], gains: [9, 0, 0, 0] }, { ...l[0], id: 3 }, l[0], l[0]]), [l[0]]); for (const bad of [null, {}, 'x']) assert.deepEqual(K.read(bad), []);
  const g = K.game(K.of('2026-12-31'), 'x'); for (const bad of [{ week: '2026-12-29' }, { week: 1 }, { week: '' }, { level: 'easy' }, { theme: undefined }]) assert.equal(restore({ ...copy(g), ...bad }), null, JSON.stringify(bad));
});
test('合作局的配合：每道题归一类，数目与记录对得上；最漂亮的一轮确实是队友懂了', () => {
  const seen = {};
  for (let s = 0; s < 300; s++) {
    const g = playAll(s, undefined, 'duo', s % 2 ? 4 : 8), d = D.bonds.duet(g.history), who = (h, i) => h.options[h.votes[i]].author;
    assert.equal(d.said, g.rounds / 2); assert.equal(d.pure + d.some + d.leak + d.lost, d.said); assert.equal(d.heard, g.rounds);
    assert.equal(d.said - d.lost, D.engine.bond(g.history, 0, 2).read); const bots = g.history.filter((h) => h.speaker % 2);
    assert.equal(d.right, bots.reduce((n, h) => n + [0, 2].filter((i) => who(h, i) === h.speaker).length, 0)); assert.equal(d.friendly, bots.reduce((n, h) => n + Number(who(h, 0) === 2) + Number(who(h, 2) === 0), 0)); assert.equal(!!d.trip, d.friendly > 0);
    if (d.best) { const h = g.history[d.best.round - 1]; assert.equal(who(h, d.best.b), d.best.a); assert.equal([1, 3].filter((i) => who(h, i) === h.speaker).length, d.best.kind === 'pure' ? 0 : 1); } else assert.equal(d.pure + d.some, 0);
    for (const k of ['pure', 'some', 'leak', 'lost']) if (d[k]) seen[k] = 1;
  }
  assert.equal(Object.keys(seen).length, 4);
});
test('存档：两种模式每一步存取后完全相同，续玩结果不变', () => {
  for (const mode of ['solo', 'duo']) for (let s = 0; s < 60; s++) {
    const end = playAll(s, null, mode); let mid = null, k = 0;
    playAll(s, (g) => { assert.deepEqual(restore(copy(g)), g); if (++k === 7 + s) mid = restore(copy(g)); }, mode);
    while (mid && mid.phase !== 'over') mid = mid.phase === 'reveal' ? ok(mid, 'next') : D.ai.step(mid, pending(mid)[0]);
    if (mid) assert.deepEqual(mid, end);
  }
  let g = newGame(5); g = ok(g, 'draft', pick(g)); assert.deepEqual(restore(copy(g)), g); // 草稿也在
  let v = toVote(5); v = ok(v, 'draft', { seat: 1, no: v.order.indexOf(2) }); assert.deepEqual(restore(copy(v)), v);
});
test('存档：结算后重载不重复计分，改坏的存档一律拒绝', () => {
  let r = toVote(6); for (const s of [1, 2, 3]) r = voteFor(r, s, 0);
  const back = restore(copy(r)); assert.deepEqual(back.scores, r.scores); assert.deepEqual(back.order, r.order);
  const bad = [(x) => { x.scores[1] += 5; }, (x) => { x.phase = 'vote'; }, (x) => { x.hands[0][0] = x.hands[1][0]; }, (x) => { x.deck.pop(); }, (x) => { x.order = [0, 0, 1, 2]; }, (x) => { x.votes[1] = x.order.indexOf(1); },
    (x) => { x.history = []; }, (x) => { x.speaker = 2; }, (x) => { x.line = 'zz'; }, (x) => { x.rounds = 5; }, (x) => { x.mode = 'z'; }, (x) => { delete x.hands; }, (x) => { x.round = 9; }, (x) => { x.rng = 'a'; }];
  bad.forEach((f, i) => { const x = copy(r); f(x); assert.equal(restore(x), null, '第 ' + i + ' 种'); });
  for (const x of [null, 1, 'a', [], {}]) assert.equal(restore(x), null);
  const d = toVote(6); const x = copy(d); x.drafts[1] = { no: d.order.indexOf(1) }; assert.equal(restore(x).drafts[1], null); // 自投的草稿丢弃
});
{ const t = { none: 0, some: 0, all: 0 }; for (let s = 0; s < 1000; s++) for (const h of playAll(s).history) t[h.outcome]++;
  console.log('  机器自对局 8000 轮：', JSON.stringify(t)); assert(t.some > t.all && t.some > t.none && t.all < 1700);
  for (let s = 0, k = 0; k < 1; s++) for (const h of playAll(s).history) for (const i of [1, 2, 3]) { const m = explain(h, i); if (m && m.why === 'more' && !k) { k = 1;
    console.log(`  示例：种子 ${s} 第 ${h.round} 轮「${D.lineById[h.line].text}」，席位 ${i} 错投 ${m.no + 1} 号`, JSON.stringify(m)); } } }
console.log(n + ' 项通过');
