/* 每日一梦：每天三封信，同一天所有人看到的一样，题目只由日期和题库决定，不联网。
   三台机器各寄一封。寄信人的答案图，在它最看重的一组标签上对得比三张诱饵都多；诱饵则在别的地方尽量像。
   所以认准寄信人看重什么，就猜得出来。 */
(function (root) {
  'use strict';
  const D = root.Dream, X = D.engine, KINDS = ['obj', 'act', 'mood'], SENDERS = [[1, 'obj'], [2, 'act'], [3, 'mood']];
  const FIRST = Date.UTC(2026, 11, 31), DAY = 86400000, CYCLE = D.LINES.length / 3; // 每 40 天把 120 句轮一遍
  const same = (card, line, k) => D.lineOf(line).tags[k].filter((x) => D.cardById[card].tags[k].includes(x));
  const isDay = (s) => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !isNaN(Date.parse(s)) && new Date(Date.parse(s)).toISOString().slice(0, 10) === s;
  const numberOf = (day) => Math.round((Date.parse(day) - FIRST) / DAY) + 1; // 第几期，2026-12-31 是第 1 期

  // 给一句话找答案图和诱饵。hard 从 0 到 2，越大诱饵越像。凑不齐就返回 null
  function letter(line, [from, kind], hard, seed, taken) {
    const l = D.lineById[line], n = (c) => same(c, line, kind).length;
    const mine = X.shuffle(l.cards.filter((c) => !D.isLoose(c, line) && !taken.includes(c) && n(c) > 0), seed), best = Math.max(0, ...mine.list.map(n));
    const answer = mine.list.find((c) => n(c) === best); if (!answer) return null;
    // 关联图里别的图也说得通，不拿来当诱饵；贴合度不低于答案的也不用
    const top = D.ai.fit(answer, line), near = D.CARDS.map((c) => c.id).filter((c) => !l.cards.includes(c) && !taken.includes(c) && n(c) < best && D.ai.fit(c, line) < top && D.ai.fit(c, line) > 0)
      .sort((a, b) => D.ai.fit(b, line) - D.ai.fit(a, line) || (a < b ? -1 : 1)), skip = [12, 5, 0][hard], pool = near.length >= skip + 8 ? near.slice(skip, skip + 8) : near.slice(-8);
    if (pool.length < 3) return null;
    const decoys = X.shuffle(pool, mine.rng), mix = X.shuffle([answer].concat(decoys.list.slice(0, 3)), decoys.rng);
    return { line, from, kind, options: mix.list, answer: mix.list.indexOf(answer) };
  }
  const ORDERS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  function of(day) {
    const no = numberOf(day), at = ((no - 1) % CYCLE + CYCLE) % CYCLE, turn = Math.floor((no - 1) / CYCLE), seed = Math.imul(no, 0x9e3779b1) >>> 0;
    const all = X.shuffle(D.LINES.map((l) => l.id), Math.imul(turn + 7, 0x85ebca6b) >>> 0).list, orders = X.shuffle(ORDERS, seed).list;
    // 三封信尽量不用重复的图，凑不出来就放宽；还不行（千里挑一）就借后一天的句子
    for (let shift = 0; shift < CYCLE; shift++) for (const strict of [true, false]) for (const o of orders) {
      const lines = all.slice((at + shift) % CYCLE * 3).slice(0, 3), out = [];
      for (let i = 0; i < 3; i++) { const x = letter(lines[i], SENDERS[o[i]], i, (seed + i * 7919) >>> 0, strict ? out.flatMap((y) => y.options) : []); if (!x) break; out.push(x); }
      if (out.length === 3) return { day, no, letters: out };
    }
    throw new Error('这一天凑不出题');
  }

  // 揭晓后的说明：寄信人最看重的一组里，答案对上了什么，选的那张对上了什么，以及选的那张在别处像在哪里
  const reason = (x, pick) => ({ kind: x.kind, answer: same(x.options[x.answer], x.line, x.kind), picked: same(x.options[pick], x.line, x.kind), other: KINDS.filter((k) => k !== x.kind).flatMap((k) => same(x.options[pick], x.line, k)).filter((t) => t !== '人') }); // 几乎每张图都有人，不算理由

  /* 本机记录：{ day, key, picks, run, last, days, right }。key 是当天题目的指纹，题库更新后对不上就重猜当天的。
     run 连续猜完的天数，last 最近猜完的一天，days 和 right 是累计天数和猜中的封数。坏记录一律当空的。 */
  const keyOf = (d) => d.letters.map((x) => x.line + x.options.join('')).join('|');
  function record(raw, d) {
    const int = (n) => Number.isInteger(n) && n >= 0, r = raw && typeof raw === 'object' ? raw : {}, ok = [r.run, r.days, r.right].every(int) && isDay(r.last);
    const valid = r.day === d.day && r.key === keyOf(d) && Array.isArray(r.picks) && r.picks.length <= 3 && r.picks.every((n) => [0, 1, 2, 3].includes(n)) && (r.picks.length < 3 || (ok && r.last >= d.day));
    return { day: d.day, key: keyOf(d), picks: valid ? r.picks.slice() : [], run: ok ? r.run : 0, last: ok ? r.last : '', days: ok ? r.days : 0, right: ok ? r.right : 0 };
  }
  const hits = (d, r) => r.picks.map((n, i) => n === d.letters[i].answer);
  // 猜一封，猜过不能改。猜完第三封才记进累计，同一天只记一次；手机日期往回拨的也不记
  function choose(d, r, no) {
    if (r.picks.length >= 3 || ![0, 1, 2, 3].includes(no)) return r;
    const x = Object.assign({}, r, { picks: r.picks.concat(no) });
    if (x.picks.length === 3 && r.last < d.day) Object.assign(x, { run: r.last && numberOf(r.last) === d.no - 1 ? r.run + 1 : 1, last: d.day, days: r.days + 1, right: r.right + hits(d, x).filter(Boolean).length });
    return x;
  }
  // 昨天或今天猜过才算还连着
  const streak = (d, r) => (r.last && d.no - numberOf(r.last) <= 1 ? r.run : 0);
  D.daily = { of, isDay, reason, record, choose, hits, streak };
})(typeof window !== 'undefined' ? window : globalThis);
