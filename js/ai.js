/* 机器席位：只收席位视图和一个随机种子，不接触裁判局面。
   贴合度 = 物件、动作、气氛三组标签的交并比加权和。出题看公开图库里的分位，交图和投票看各席偏好。 */
(function (root) {
  'use strict';
  const D = root.Dream, X = D.engine;
  const KINDS = ['obj', 'act', 'mood'], NAME = { obj: '物件', act: '动作', mood: '气氛' };
  const EVEN = [4, 3, 3], BAND = [0.78, 0.92];
  // 按席位：权重依次对应物件、动作、气氛。真人席不用偏好（双人局的第三席也是真人）。
  const TASTE = [null, [5, 3, 2], [2, 5, 3], [2, 2, 6]];
  const UNIT = 840; // 1 到 8 的公倍数：每组并集不超过 8 个标签时贴合度恒为整数，同分判断不受浮点误差影响

  const both = (card, line, k) => D.lineOf(line).tags[k].filter((x) => D.cardById[card].tags[k].includes(x));
  // 三组各自的加权得分，空并集算零
  function parts(card, line, w) {
    return KINDS.map((k, i) => {
      const n = both(card, line, k).length, all = D.cardById[card].tags[k].length + D.lineOf(line).tags[k].length - n;
      return all ? (w[i] * UNIT * n) / all : 0;
    });
  }
  const fit = (card, line, w) => parts(card, line, w || EVEN).reduce((a, b) => a + b, 0);

  // 固定公开样本库就是整副图库，与本局发牌无关。返回这张图的贴合度超过其余样本的比例。
  const samples = {};
  function percentile(card, line) {
    const all = samples[line] || (samples[line] = D.CARDS.map((c) => ({ id: c.id, n: fit(c.id, line) })));
    const n = fit(card, line), rest = all.filter((s) => s.id !== card);
    return rest.filter((s) => s.n < n).length / rest.length;
  }

  const oneOf = (list, rnd) => list[Math.floor(X.nextRandom(rnd).value * list.length)];
  const best = (list, f, rnd) => { const n = list.map(f), m = Math.max(...n); return oneOf(list.filter((_, i) => n[i] === m), rnd); };

  function decide(v, rnd) {
    if (v.phase === 'compose') { // 避开本局用过的句子，在超过样本 78% 到 92% 的图句对里按种子选一组；一组都没有就取最接近的
      const used = v.history.map((h) => h.line), pairs = [];
      for (const card of v.hand) for (const l of D.linesFor(card)) if (!used.includes(l.id)) pairs.push({ card, line: l.id });
      return best(pairs, (p) => { const q = percentile(p.card, p.line); return Math.min(0, q - BAND[0], BAND[1] - q); }, rnd);
    }
    const w = TASTE[v.seat];
    if (v.phase === 'submit') return { card: best(v.hand, (c) => fit(c, v.publicLine, w), rnd) };
    const nos = v.options.map((_, i) => i).filter((i) => !v.options[i].mine);
    return { no: best(nos, (i) => fit(v.options[i].card, v.publicLine, w), rnd) };
  }

  /* 误判说明：只用揭晓后的公开记录，按该席投票时的同一套权重重算。猜中或未投票时返回 null。
     why：more 对上的标签更多；purer 标签不更多但无关内容更少；tie 同分；blank 全都对不上；guess 真人，只列共同点 */
  function explain(h, seat, mode) {
    const no = h.votes[seat];
    if (no === null || h.options[no].author === h.speaker) return null;
    const card = h.options[no].card, answer = h.options.find((o) => o.author === h.speaker).card, w = X.seatsOf(mode)[seat].kind === 'ai' && TASTE[seat];
    if (!w) return { seat, no, why: 'guess', shared: KINDS.flatMap((k) => both(card, h.line, k)) };
    const a = parts(card, h.line, w), b = parts(answer, h.line, w), gap = a.map((x, i) => x - b[i]);
    if (gap.reduce((x, y) => x + y, 0) === 0) return { seat, no, why: a.some(Boolean) ? 'tie' : 'blank' };
    const kind = KINDS[gap.indexOf(Math.max(...gap))], shared = both(card, h.line, kind), other = both(answer, h.line, kind);
    return { seat, no, why: shared.length > other.length ? 'more' : 'purer', kind, shared, other };
  }

  /* 全猜中的说明：答案和最像的一张诱饵各对上哪些标签。诱饵按均衡权重挑，同分取编号小的。 */
  function explainAll(h) {
    if (h.outcome !== 'all') return null;
    const tags = (o) => KINDS.flatMap((k) => both(o.card, h.line, k)), at = h.options.findIndex((o) => o.author === h.speaker);
    const nos = h.options.map((_, i) => i).filter((i) => i !== at), n = nos.map((i) => fit(h.options[i].card, h.line)), no = nos[n.indexOf(Math.max(...n))];
    return { no, answer: tags(h.options[at]), decoy: tags(h.options[no]) };
  }

  // 答案图的另外两种读法：从它的题库句里挑与原句、与彼此共同标签最少的两句，同数取编号小的
  function others(h) {
    const all = (id) => KINDS.flatMap((k) => D.lineOf(id).tags[k]), said = all(h.line), out = [];
    const pool = D.linesFor(h.options.find((o) => o.author === h.speaker).card).map((l) => l.id).filter((id) => id !== h.line);
    while (out.length < 2) {
      const n = pool.map((id) => all(id).filter((x) => said.includes(x)).length), id = pool.splice(n.indexOf(Math.min(...n)), 1)[0];
      out.push(id); said.push(...all(id));
    }
    return out;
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

  const favorite = (seat) => NAME[KINDS[TASTE[seat].indexOf(Math.max(...TASTE[seat]))]];
  D.ai = { NAME, TASTE, fit, percentile, decide, explain, explainAll, others, favorite, seedFor, step };
})(typeof window !== 'undefined' ? window : globalThis);
