/* 机器席位：只收席位视图和一个随机种子，不接触裁判局面。
   贴合度 = 物件、动作、气氛、寓意、颜色五组标签的交并比加权和。出题看公开图库里的分位，交图和投票看各席偏好。 */
(function (root) {
  'use strict';
  const D = root.Dream, X = D.engine;
  const KINDS = D.KINDS, NAME = { obj: '物件', act: '动作', mood: '气氛', idea: '寓意', hue: '颜色' };
  const EVEN = [4, 3, 3, 1, 1], BAND = [0.8, 0.94], DEEP = [0.65, 0.85];
  // DEEP：老手档的阿远出题藏深一点。他投票最容易想岔，而他出题时投的正好是另外三个更准的人，和大家一样白就总被全猜中
  // 按席位：权重依次对应物件、动作、气氛、寓意、颜色。阿灯几乎不看气氛，和石头才不会总投同一张；但不能降到零，否则单人局只写气氛词就能占便宜。真人席不用偏好（双人局的第三席也是真人）。
  const TASTE = [null, [9, 8, 1, 1, 1], [6, 14, 11, 6, 2], [8, 7, 9, 3, 2]];
  const GUEST = [8, 7, 5, 9, 1]; // 阿远，单人局里和小潮轮着坐第三席
  /* 机器水平。新手只看自己最看重的一组，也不联想近义词；老手样样都顾到，只数句子里的词对上几个，不嫌图里东西多；
     还知道机器出题从不说得太白（见 BAND），所以这轮由机器出题时，不投贴得过分的图。三档都只用公开信息，出题的难度范围相同。权重里各席最看重的一组不变。 */
  const LEVELS = {
    easy: { guest: [0, 0, 0, 1, 0], taste: [null, [1, 0, 0, 0, 0], [0, 1, 0, 0, 0], [0, 0, 1, 0, 0]], kin: false },
    mid: { guest: GUEST, taste: TASTE, kin: true },
    hard: { guest: [9, 9, 6, 10, 1], taste: [null, [9, 6, 3, 1, 1], [6, 8, 4, 3, 1], [6, 4, 7, 2, 2]], kin: true, wide: true, wary: true }
  };
  const levelOf = (x) => LEVELS[x || 'mid'], tasteOf = (L, seat, guest) => (guest && seat === 2 ? L.guest : L.taste[seat]);
  const UNIT = 840; // 1 到 8 的公倍数：每组并集不超过 8 个标签时贴合度恒为整数，同分判断不受浮点误差影响

  const both = (card, line, k) => D.lineOf(line).tags[k].filter((x) => D.cardById[card].tags[k].includes(x));
  // 各组各自的加权得分，空并集算零。wide：分母只算句子里的词
  function parts(card, line, w, wide) {
    return KINDS.map((k, i) => {
      const n = both(card, line, k).length, said = D.lineOf(line).tags[k].length, all = wide ? said : D.cardById[card].tags[k].length + said - n;
      return all ? (w[i] * UNIT * n) / all : 0;
    });
  }
  const fit = (card, line, w, wide) => parts(card, line, w || EVEN, wide).reduce((a, b) => a + b, 0);

  // 固定公开样本库就是整副图库，与本局发牌无关。返回这张图的贴合度超过其余样本的比例。
  const samples = {};
  function percentile(card, line) {
    const all = samples[line] || (samples[line] = D.CARDS.map((c) => ({ id: c.id, n: fit(c.id, line) })));
    const n = fit(card, line), rest = all.filter((s) => s.id !== card);
    return rest.filter((s) => s.n < n).length / rest.length;
  }

  // 近义联想：句子里没直接对上的词，有几个和图里的词相近。只在贴合度相同时用来取舍
  const near = {}; for (const p of D.KIN) { const [a, b] = split(p); (near[a] = near[a] || []).push(b); (near[b] = near[b] || []).push(a); }
  function split(p) { const all = new Set(D.CARDS.flatMap((c) => KINDS.flatMap((k) => c.tags[k]))); for (let i = 1; i < p.length; i++) if (all.has(p.slice(0, i)) && all.has(p.slice(i))) return [p.slice(0, i), p.slice(i)]; throw new Error('不认得的近义词：' + p); }
  function kin(card, line) {
    const has = KINDS.flatMap((k) => D.cardById[card].tags[k]);
    return KINDS.flatMap((k) => D.lineOf(line).tags[k]).filter((x) => !has.includes(x)).map((x) => [x, (near[x] || []).find((y) => has.includes(y))]).filter((x) => x[1]);
  }

  /* 只读得出一个词的句子（只会是人自己写的）。几张图都沾边时，老手不各猜各的，都挑这个词最显眼的一张：
     同组里别的标签越少、整张图越单纯、这个词排得越靠前，就越显眼。否则三台机器各投各的，写一个词就能稳拿“部分猜中”。沾不上边的图返回 null。 */
  const lone = (L, line) => { if (!L.wide) return null; const t = D.lineOf(line).tags, all = KINDS.flatMap((k) => t[k].map((x) => [k, x])); return all.length === 1 ? all[0] : null; };
  function focus(card, [k, x]) {
    const t = D.cardById[card].tags, at = t[k].indexOf(x);
    return at < 0 ? null : -(t[k].length * 10000 + KINDS.reduce((n, q) => n + t[q].length, 0) * 100 + at);
  }

  const oneOf = (list, rnd) => list[Math.floor(X.nextRandom(rnd).value * list.length)];
  const tops = (list, f) => { const n = list.map(f), m = Math.max(...n); return list.filter((_, i) => n[i] === m); };
  const best = (list, f, rnd, then) => { const t = tops(list, f); return oneOf(then ? tops(t, then) : t, rnd); };

  /* 出题的脾气：几组都合格时，新手和普通挑自己最看重的一组对上得最多的，猜的人摸得清。老手样样顾到，出题也不露偏好。 */
  const favOf = (seat, guest) => { const w = tasteOf(LEVELS.mid, seat, guest); return w.indexOf(Math.max(...w)); };
  const leads = (card, line, f) => { const n = KINDS.map((k) => both(card, line, k).length); return n[f] > 0 && n[f] === Math.max(...n); };

  // 老手起疑：出题的是机器，这张图却贴题得超出机器出题的范围
  const fishy = (L, mode, speaker, card, line) => !!L.wary && X.seatsOf(mode)[speaker].kind === 'ai' && percentile(card, line) > BAND[1];

  function decide(v, rnd) {
    if (v.phase === 'compose') { // 避开本局用过的句子，在超过样本 80% 到 94% 的图句对里选；一组都没有就取最接近的。合格的里头先挑合自己脾气的，再按种子选
      const used = v.history.map((h) => h.line), pairs = [], band = v.level === 'hard' && v.guest && v.seat === 2 ? DEEP : BAND;
      for (const card of v.hand) for (const l of D.linesFor(card)) if (!used.includes(l.id) && !D.isLoose(card, l.id)) pairs.push({ card, line: l.id });
      return best(pairs, (p) => { const q = percentile(p.card, p.line); return Math.min(0, q - band[0], band[1] - q); }, rnd,
        v.level !== 'hard' && X.seatsOf(v.mode)[v.seat].kind === 'ai' ? (p) => Number(leads(p.card, p.line, favOf(v.seat, v.guest))) : undefined);
    }
    const L = levelOf(v.level), like = (c) => fit(c, v.publicLine, tasteOf(L, v.seat, v.guest), L.wide), one = lone(L, v.publicLine);
    const then = (c) => (one && focus(c, one)) || (L.kin ? kin(c, v.publicLine).length : 0);
    if (v.phase === 'submit') return { card: best(v.hand, like, rnd, then) };
    const all = v.options.map((_, i) => i).filter((i) => !v.options[i].mine), fair = all.filter((i) => !fishy(L, v.mode, v.speaker, v.options[i].card, v.publicLine)), nos = fair.length ? fair : all;
    return { no: best(nos, (i) => like(v.options[i].card), rnd, (i) => then(v.options[i].card)) };
  }

  /* 误判说明：只用揭晓后的公开记录，按该席投票时的同一套权重重算。猜中或未投票时返回 null。
     why：more 对上的标签更多；purer 标签不更多但无关内容更少；kin 同分但近义的词更多；focus 只有一个词，老手挑它最显眼的一张；tie 同分；blank 全都对不上；wary 老手嫌答案太贴题；guess 真人，只列共同点，界面要注明是推测；old 题库更新前投的票 */
  function explain(h, seat, mode, level, guest) {
    const no = h.votes[seat];
    if (no === null || h.options[no].author === h.speaker) return null;
    const card = h.options[no].card, answer = h.options.find((o) => o.author === h.speaker).card, L = levelOf(level), w = X.seatsOf(mode)[seat].kind === 'ai' && tasteOf(L, seat, guest);
    if (!w) return { seat, no, why: 'guess', shared: KINDS.flatMap((k) => both(card, h.line, k)) };
    const a = parts(card, h.line, w, L.wide), b = parts(answer, h.line, w, L.wide), gap = a.map((x, i) => x - b[i]);
    const lead = gap.reduce((x, y) => x + y, 0), odd = (c) => fishy(L, mode, h.speaker, c, h.line);
    if (lead <= 0 && odd(answer) && !odd(card)) return { seat, no, why: 'wary' };
    if (lead < 0) return { seat, no, why: 'old' }; // 旧存档：投票时的标签和现在不同，按今天的算式解释不通，就不编理由
    const one = lone(L, h.line); if (lead === 0 && one && focus(card, one) > focus(answer, one)) return { seat, no, why: 'focus', word: one[1] };
    if (lead === 0) { const k = L.kin ? kin(card, h.line) : []; if (k.length && k.length > kin(answer, h.line).length) return { seat, no, why: 'kin', kin: k[0] }; return { seat, no, why: a.some(Boolean) ? 'tie' : 'blank', only: level === 'easy' ? KINDS[w.indexOf(1)] : undefined }; }
    const kind = KINDS[gap.indexOf(Math.max(...gap))], shared = both(card, h.line, kind), other = both(answer, h.line, kind);
    const f = w.indexOf(Math.max(...w)); // 这台机器最看重的一组谁占上风。真正输在别的组时，界面要说清楚
    return { seat, no, why: shared.length > other.length ? 'more' : 'purer', kind, shared, other, fav: KINDS[f], lead: Math.sign(gap[f]) };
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

  const favorite = (seat, guest) => NAME[KINDS[favOf(seat, guest)]];
  // 揭晓后的说明：机器出题时从哪几个词想起。真人出题、老手，或这一轮没有合脾气的图句时返回 null
  function voice(h, mode, level, guest) {
    if (level === 'hard' || X.seatsOf(mode)[h.speaker].kind !== 'ai') return null;
    const f = favOf(h.speaker, guest), card = h.options.find((o) => o.author === h.speaker).card;
    return leads(card, h.line, f) ? { seat: h.speaker, kind: KINDS[f], tags: both(card, h.line, KINDS[f]) } : null;
  }
  D.ai = { NAME, TASTE, GUEST, LEVELS, fit, percentile, kin, decide, explain, explainAll, voice, others, favorite, seedFor, step };
})(typeof window !== 'undefined' ? window : globalThis);
