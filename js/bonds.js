/* 默契簿：同样两位真人跨局对上了几次。纯函数，存取由界面负责，只认称呼。
   一对的记录是 { a, b, games }，games 新的在前；每局 { id, seed, day, ab, ba }，
   ab 是 a 出题时 b 猜中的 [次数, 机会]，ba 反过来。 */
(function (root) {
  'use strict';
  const D = root.Dream, X = D.engine;
  const PAIRS = 30, GAMES = 50, SPARE = ['甲', '乙', '丙', '丁'];
  const named = (n) => !SPARE.includes(n); // 没改过称呼的，下次多半换了人，不记
  const same = (p, a, b) => (p.a === a && p.b === b) || (p.a === b && p.b === a);

  // 坏记录直接略过
  const count = (x) => Array.isArray(x) && x.length === 2 && x.every((n) => Number.isInteger(n) && n >= 0) && x[0] <= x[1] && x[1] >= 1 && x[1] <= 2;
  const isGame = (g) => !!g && typeof g.id === 'string' && Number.isInteger(g.seed) && count(g.ab) && count(g.ba);
  const isName = (n) => typeof n === 'string' && n !== '' && X.cleanNames([n, ''], 2)[0] === n && named(n);
  function read(raw) {
    const out = [];
    for (const p of Array.isArray(raw) ? raw : []) {
      if (!p || !isName(p.a) || !isName(p.b) || p.a === p.b || !Array.isArray(p.games) || out.some((o) => same(o, p.a, p.b))) continue;
      const games = p.games.filter(isGame).slice(0, GAMES).map((g) => ({ id: g.id, seed: g.seed, day: /^\d{4}-\d\d-\d\d$/.test(g.day) ? g.day : '', ab: g.ab.slice(), ba: g.ba.slice() }));
      if (games.length) out.push({ a: p.a, b: p.b, games });
    }
    return out.slice(0, PAIRS);
  }

  // 记下一局。同一局再记不重复；同牌重玩（种子相同）答案已经知道，也不算
  function log(raw, st, day) {
    let list = read(raw);
    if (st.phase !== 'over' || st.mode === 'solo') return list;
    const t = X.seatsOf(st.mode, st.names), who = t.map((_, i) => i).filter((i) => t[i].kind === 'human' && named(t[i].name));
    who.forEach((i, k) => who.slice(k + 1).forEach((j) => {
      const old = find(list, t[i].name, t[j].name), p = old || { a: t[i].name, b: t[j].name, games: [] };
      if (p.games.some((g) => g.id === st.gameId || g.seed === st.seed)) return;
      const r = X.bond(st.history, p.a === t[i].name ? i : j, p.a === t[i].name ? j : i);
      const g = { id: st.gameId, seed: st.seed, day, ab: [r.ab.read, r.ab.asked], ba: [r.ba.read, r.ba.asked] };
      list = [{ a: p.a, b: p.b, games: [g].concat(p.games).slice(0, GAMES) }].concat(list.filter((x) => x !== old));
    }));
    return list.slice(0, PAIRS);
  }
  const find = (list, a, b) => list.find((p) => same(p, a, b));

  function sum(p) {
    const add = (k, i) => p.games.reduce((n, g) => n + g[k][i], 0), ab = [add('ab', 0), add('ab', 1)], ba = [add('ba', 0), add('ba', 1)];
    return { n: p.games.length, ab, ba, read: ab[0] + ba[0], asked: ab[1] + ba[1] };
  }
  // 投票时有三张可选，闭着眼投也有三分之一。机会太少就不下结论
  function verdict(s) {
    if (s.asked < 8) return '才刚开始，多玩几局再看。';
    const r = s.read / s.asked;
    return r < 0.4 ? '和闭着眼投差不多，正好多聊聊。' : r < 0.65 ? '比闭着眼投准得多。' : '你们常常看到同一处。';
  }
  /* 想到两处：同一句话，两个人认准了不同的图。每轮至多取一对，先取两张图最不像的（共同标签最少），同样不像取先出现的。
     meant：a 出的题，b 投了别的；saw：机器出的题，a 和 b 各投各的。只摆出两张图，不评价人。 */
  function apart(st, max) {
    const t = X.seatsOf(st.mode, st.names, st.guest), human = (i) => t[i].kind === 'human', common = (x, y) => D.KINDS.flatMap((k) => D.cardById[x].tags[k].filter((q) => D.cardById[y].tags[k].includes(q)));
    const all = st.history.flatMap((h) => {
      const at = (i) => h.options[h.votes[i]].card, answer = h.options.find((o) => o.author === h.speaker).card, out = [], add = (kind, a, b, x, y) => { if (x !== y) out.push({ round: h.round, line: h.line, kind, a, b, cards: [x, y], common: common(x, y) }); };
      const voters = [0, 1, 2, 3].filter((i) => i !== h.speaker), who = voters.filter(human);
      if (st.mode === 'solo' ? true : human(h.speaker)) for (const i of st.mode === 'solo' && human(h.speaker) ? voters : who) add('meant', h.speaker, i, answer, at(i));
      else who.forEach((a, k) => who.slice(k + 1).forEach((b) => add('saw', a, b, at(a), at(b))));
      return out.sort((x, y) => x.common.length - y.common.length).slice(0, 1);
    });
    return all.sort((x, y) => x.common.length - y.common.length || x.round - y.round).slice(0, max || 2);
  }
  // 双人局里两人从没想到两处时，纪念卡改用对方接住的一句：先挑别人没全看懂的，同样的取最近一轮。一次也没接住就返回 null
  function caught(st) {
    if (st.mode !== 'duo') return null;
    const l = st.history.filter((h) => h.speaker % 2 === 0 && h.rows[2 - h.speaker].hit), h = l.filter((x) => x.outcome === 'some').pop() || l.pop();
    return h ? { round: h.round, line: h.line, kind: 'caught', a: h.speaker, b: 2 - h.speaker, cards: [h.options.find((o) => o.author === h.speaker).card], common: [] } : null;
  }
  /* 合作局的配合：把每一轮归到一类。
     真人出题 4 种：pure 只有队友懂，some 队友和一台机器懂，leak 全懂了，lost 队友没懂；机器出题看两位各猜中几次，自己人骗自己人另记一笔。
     best：最漂亮的一轮，先挑 pure，再挑 some，同样的取先出现的，没有就是 null。 */
  function duet(history) {
    const r = { said: 0, pure: 0, some: 0, leak: 0, lost: 0, heard: 0, right: 0, friendly: 0, best: null, trip: null };
    for (const h of history) {
      const hit = (i) => h.rows[i].hit;
      if (h.speaker % 2) { r.heard += 2; r.right += Number(hit(0)) + Number(hit(2)); }
      if (h.speaker % 2) { const own = [[0, 2], [2, 0]].filter(([a, b]) => h.options[h.votes[b]].author === a); r.friendly += own.length; if (own.length && !r.trip) r.trip = { round: h.round, from: own[0][0], to: own[0][1], line: h.line, card: h.options[h.votes[own[0][1]]].card }; continue; }
      const mate = 2 - h.speaker, bots = Number(hit(1)) + Number(hit(3)), kind = !hit(mate) ? 'lost' : ['pure', 'some', 'leak'][bots];
      r.said++; r[kind]++;
      if ((kind === 'pure' || kind === 'some') && (!r.best || (kind === 'pure' && r.best.kind === 'some'))) r.best = { kind, round: h.round, a: h.speaker, b: mate, line: h.line, card: h.options.find((o) => o.author === h.speaker).card };
    }
    return r;
  }
  D.bonds = { duet, apart, caught, GAMES, named, read, log, find, sum, verdict };
})(typeof window !== 'undefined' ? window : globalThis);
