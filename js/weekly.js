/* 每周梦境：每周一换一个主题，同一周大家拿到的牌、遇到的机器都一样，四轮单人局，机器固定是普通。
   题目只由日期和图库决定，不联网。纯函数，存取由界面负责。
   本机记录是一个列表，新的在前，每周只记第一次玩完的那局：{ week, id, theme, score, place, gains }。 */
(function (root) {
  'use strict';
  const D = root.Dream, X = D.engine;
  const FIRST = Date.UTC(2026, 11, 28), WEEK = 7 * 86400000, ROUNDS = 4, KEEP = 104; // 第 1 周从 2026-12-28 起，周一换新
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  const numberOf = (week) => Math.round((Date.parse(week) - FIRST) / WEEK) + 1;
  const isWeek = (s) => D.daily.isDay(s) && (Date.parse(s) - FIRST) % WEEK === 0;
  const monday = (day) => iso(FIRST + Math.floor((Date.parse(day) - FIRST) / WEEK) * WEEK);

  // 四周一轮，四个主题各来一次，先后按轮次打乱；上一轮最后一个不会紧接着再来
  const names = Object.keys(D.THEMES), mod = (a, n) => ((a % n) + n) % n;
  function order(turn) {
    const mix = (t) => X.shuffle(names, Math.imul(t + 11, 0x85ebca6b) >>> 0).list, l = mix(turn), last = mix(turn - 1).pop();
    // 只挪前两个，最后一个不动，所以下一轮看到的“上一个”仍然准
    return l[0] === last ? [l[1], l[0]].concat(l.slice(2)) : l;
  }
  function of(day) {
    const week = monday(day), no = numberOf(week), n = names.length;
    return { week, no, theme: order(Math.floor((no - 1) / n))[mod(no - 1, n)], seed: Math.imul(no + 1000, 0x9e3779b1) >>> 0 };
  }
  const game = (w, id) => { const g = X.newGame(w.seed, id, 'solo', undefined, ROUNDS, false, 'mid', w.theme, w.seed % 2 === 0); g.week = w.week; return g; };

  const int = (n, a, b) => Number.isInteger(n) && n >= a && n <= b;
  function read(raw) {
    const out = [];
    for (const x of Array.isArray(raw) ? raw : []) {
      if (!x || !isWeek(x.week) || typeof x.id !== 'string' || !D.isTheme(x.theme) || !int(x.place, 1, 4) || !Array.isArray(x.gains) || x.gains.length !== ROUNDS || !x.gains.every((n) => int(n, 0, 5)) || out.some((o) => o.week === x.week)) continue;
      out.push({ week: x.week, id: x.id, theme: x.theme, score: x.gains.reduce((a, b) => a + b, 0), place: x.place, gains: x.gains.slice() }); // 总分由各轮相加，改坏的不算数
    }
    return out.sort((a, b) => (a.week < b.week ? 1 : -1)).slice(0, KEEP);
  }
  // 玩完记一次；这一周已经记过就不动，牌都见过了
  function log(raw, st) {
    const l = read(raw); if (!st.week || st.phase !== 'over' || l.some((x) => x.week === st.week)) return l;
    return read([{ week: st.week, id: st.gameId, theme: st.theme, place: 1 + st.scores.filter((n) => n > st.scores[0]).length, gains: st.history.map((h) => h.rows[0].total) }].concat(l));
  }
  const find = (l, week) => l.find((x) => x.week === week);
  // 连着玩了几周：上一周或这一周玩过才算还连着
  function streak(l, week) {
    let at = numberOf(week), n = 0; const has = (no) => l.some((x) => numberOf(x.week) === no); if (!has(at)) at--;
    while (has(at)) { n++; at--; } return n;
  }
  const best = (l) => l.reduce((m, x) => Math.max(m, x.score), 0);
  D.weekly = { ROUNDS, of, game, isWeek, numberOf, read, log, find, streak, best };
})(typeof window !== 'undefined' ? window : globalThis);
