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
  D.bonds = { GAMES, named, read, log, find, sum, verdict };
})(typeof window !== 'undefined' ? window : globalThis);
