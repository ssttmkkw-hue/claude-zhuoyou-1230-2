/* 每日一梦：每天三封信，同一天所有人看到的一样，题目只由日期和题库决定，不联网。
   三封由浅入深：第一封讲看得见的东西或动作，第二封讲心情，第三封是阿远的隐喻，别的图也说得通。
   每一封都有依据：答案图在寄信人最看重的一组标签上，对得比三张诱饵都多。所以认准寄信人看重什么，就猜得出来。 */
(function (root) {
  'use strict';
  const D = root.Dream, X = D.engine, KINDS = ['obj', 'act', 'mood', 'idea'];
  const FIRST = Date.UTC(2026, 11, 31), DAY = 86400000;
  // 每一封可能的寄信人：席位、看重的一组、是不是阿远（他替小潮坐第三席）。第一封由阿灯和小潮轮着寄，小潮寄不了的句子归阿灯
  const SENDERS = [[[2, 'act'], [1, 'obj']], [[3, 'mood']], [[2, 'idea', true]]];
  const same = (card, line, k) => D.lineOf(line).tags[k].filter((x) => D.cardById[card].tags[k].includes(x));
  const isDay = (s) => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !isNaN(Date.parse(s)) && new Date(Date.parse(s)).toISOString().slice(0, 10) === s;
  const numberOf = (day) => Math.round((Date.parse(day) - FIRST) / DAY) + 1; // 第几期，2026-12-31 是第 1 期

  /* 给一句话找答案图和诱饵，凑不齐就返回 null。at 是第几封：
     0 诱饵处处不如答案；1 诱饵只在心情上不如，东西和动作可以更像；2 诱饵从最像的里挑，这句话本来就能配的图也算，并且至少有一张。 */
  const size = (c, line, kinds) => kinds.reduce((n, k) => n + same(c, line, k).length, 0);
  function letter(line, [from, kind, guest], at, seed, taken) {
    const l = D.lineById[line], n = (c) => size(c, line, [kind]);
    const mine = X.shuffle(l.cards.filter((c) => !D.isLoose(c, line) && !taken.includes(c) && n(c) > 0), seed), best = Math.max(0, ...mine.list.map(n)); if (!best) return null;
    // 先把每张图的分数算好再排，首页要等它，不能慢。分高的在前，同分取编号小的
    const all = D.CARDS.map((c) => c.id).filter((c) => !taken.includes(c) && n(c) < best).map((c) => ({ c, fit: D.ai.fit(c, line), own: l.cards.includes(c) })).filter((x) => x.fit > 0);
    for (const x of all) x.by = x.fit + (at === 1 ? 1e6 * size(x.c, line, ['obj', 'act']) : 0);
    const far = all.filter((x) => !x.own).sort((a, b) => b.by - a.by || (a.c < b.c ? -1 : 1)), near = all.filter((x) => x.own && !D.isLoose(x.c, line)).map((x) => x.c);
    for (const answer of mine.list.filter((c) => n(c) === best)) {
      const top = D.ai.fit(answer, line), pool = (at === 0 ? far.filter((x) => x.fit < top).slice(8, 18) : far.slice(0, at === 1 ? 8 : 6)).map((x) => x.c), also = at === 2 ? X.shuffle(near, mine.rng).list.slice(0, 2) : [];
      if (pool.length + also.length < 3 || (at === 2 && !also.length)) continue;
      const decoys = X.shuffle(pool, mine.rng), mix = X.shuffle([answer].concat(also, decoys.list).slice(0, 4), decoys.rng);
      return Object.assign({ line, from, kind, options: mix.list, answer: mix.list.indexOf(answer) }, guest ? { guest } : {});
    }
    return null;
  }
  // 把题库句分给三封信：先看读法合不合适，再看凑不凑得出题，三份尽量一样多。每份各自轮完一遍才重来
  const LIKES = { 直白: [0, 1, 2], 俏皮: [0, 1, 2], 心情: [1, 0, 2], 诗意: [2, 1, 0], 隐喻: [2, 1, 0] };
  let shares = null;
  function pools() {
    if (shares) return shares;
    const out = [[], [], []], room = D.LINES.length / 3, able = (l, i) => SENDERS[i].some((s) => letter(l.id, s, i, 1, []));
    for (const kind of ['隐喻', '心情', '直白', '诗意', '俏皮']) for (const l of D.LINES.filter((x) => D.styleOf(x.id) === kind)) {
      const i = LIKES[kind].find((x) => out[x].length < room && able(l, x)), to = i === undefined ? LIKES[kind].find((x) => able(l, x)) : i; if (to !== undefined) out[to].push(l.id);
    }
    return (shares = out);
  }
  function of(day) {
    const no = numberOf(day), seed = Math.imul(no, 0x9e3779b1) >>> 0, out = [];
    pools().forEach((pool, i) => {
      const n = pool.length, at = (((no - 1) % n) + n) % n, turn = Math.floor((no - 1) / n), line = X.shuffle(pool, Math.imul(turn * 3 + i + 7, 0x85ebca6b) >>> 0).list[at];
      const from = SENDERS[i].length > 1 && no % 2 ? SENDERS[i].slice().reverse() : SENDERS[i], sd = (seed + i * 7919) >>> 0;
      // 三封信尽量不用重复的图，凑不出来就放宽
      for (const taken of [out.flatMap((y) => y.options), []]) for (const s of from) if (out.length === i) { const x = letter(line, s, i, sd, taken); if (x) out.push(x); }
    });
    return { day, no, letters: out };
  }

  // 揭晓后的说明：寄信人最看重的一组里，答案对上了什么，选的那张对上了什么，以及选的那张在别处像在哪里。also：这句话本来也能配选的那张
  const reason = (x, pick) => ({ kind: x.kind, answer: same(x.options[x.answer], x.line, x.kind), picked: same(x.options[pick], x.line, x.kind), other: KINDS.filter((k) => k !== x.kind).flatMap((k) => same(x.options[pick], x.line, k)).filter((t) => t !== '人'), also: D.lineById[x.line].cards.includes(x.options[pick]) && !D.isLoose(x.options[pick], x.line) }); // 几乎每张图都有人，不算理由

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
  D.daily = { of, pools, isDay, reason, record, choose, hits, streak };
})(typeof window !== 'undefined' ? window : globalThis);
