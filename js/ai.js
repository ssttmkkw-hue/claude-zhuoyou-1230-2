/* 机器席位（占位规则）：只收席位视图和一个随机种子，不接触裁判局面。
   贴合度 = 图与句共有的物件、动作、气氛标签个数。第 3 轮换成加权交并比与三种偏好。 */
(function (root) {
  'use strict';
  const D = root.Dream, X = D.engine;

  const fit = (card, line) => {
    const c = D.cardById[card].tags, l = D.lineById[line].tags;
    return ['obj', 'act', 'mood'].reduce((n, k) => n + l[k].filter((x) => c[k].includes(x)).length, 0);
  };
  const oneOf = (list, rnd) => list[Math.floor(X.nextRandom(rnd).value * list.length)];
  const best = (list, f, rnd) => { const m = Math.max(...list.map(f)); return oneOf(list.filter((x) => f(x) === m), rnd); };

  function decide(v, rnd) {
    if (v.phase === 'compose') { // 取自己手牌里贴合度居中的一档，避开本局用过的句子
      const used = v.history.map((h) => h.line), pairs = [];
      for (const card of v.hand) for (const l of D.linesFor(card)) if (!used.includes(l.id)) pairs.push({ card, line: l.id });
      const sorted = pairs.map((p) => fit(p.card, p.line)).sort((a, b) => a - b), mid = sorted[sorted.length >> 1];
      return oneOf(pairs.filter((p) => fit(p.card, p.line) === mid), rnd);
    }
    if (v.phase === 'submit') return { card: best(v.hand, (c) => fit(c, v.publicLine), rnd) };
    const nos = v.options.map((_, i) => i).filter((i) => !v.options[i].mine);
    return { no: best(nos, (i) => fit(v.options[i].card, v.publicLine), rnd) };
  }

  // 每次决策的种子只由局种子、轮次、阶段、席位决定，与他人的暗选无关
  const seedFor = (st, seat) => X.nextRandom(st.seed ^ Math.imul(st.round * 64 + ['compose', 'submit', 'vote'].indexOf(st.phase) * 8 + seat + 1, 0x9e3779b1)).state;

  function step(st, seat) {
    const send = (s, type, x) => {
      const r = X.act(s, Object.assign({ type, seat, gameId: s.gameId, seq: s.seq }, x));
      if (!r.ok) throw new Error('机器动作被拒：' + r.error);
      return r.state;
    };
    return send(send(st, 'draft', decide(X.viewFor(st, seat), seedFor(st, seat))), 'lock');
  }

  D.ai = { fit, decide, seedFor, step };
})(typeof window !== 'undefined' ? window : globalThis);
