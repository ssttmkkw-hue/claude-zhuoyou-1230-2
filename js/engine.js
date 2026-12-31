/* 裁判：持有完整局面的纯函数。界面只能读 viewFor() 的副本，只能经 act() 改动局面。 */
(function (root) {
  'use strict';
  const D = (root.Dream = root.Dream || {});

  // mulberry32：状态是一个 32 位整数，可随局面一起保存
  function nextRandom(s) {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = s;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return { state: s, value: ((x ^ (x >>> 14)) >>> 0) / 4294967296 };
  }
  function shuffle(list, rng) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const r = nextRandom(rng);
      rng = r.state;
      const j = Math.floor(r.value * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return { list: a, rng };
  }

  // 单人局一人对三机器；双人局由第二位真人替下小潮，两人隔席而坐，轮流间隔出题；三人局只留阿灯，四人局没有机器
  const seat = (name, kind, mark) => ({ name, kind, mark });
  const TABLES = {
    solo: [seat('你', 'human', '●'), seat('阿灯', 'ai', '▲'), seat('小潮', 'ai', '◆'), seat('石头', 'ai', '■')],
    duo: [seat('甲', 'human', '●'), seat('阿灯', 'ai', '▲'), seat('乙', 'human', '◆'), seat('石头', 'ai', '■')],
    trio: [seat('甲', 'human', '●'), seat('阿灯', 'ai', '▲'), seat('乙', 'human', '◆'), seat('丙', 'human', '■')],
    quad: [seat('甲', 'human', '●'), seat('乙', 'human', '▲'), seat('丙', 'human', '◆'), seat('丁', 'human', '■')]
  };
  const isMode = (m) => Object.prototype.hasOwnProperty.call(TABLES, m), PEOPLE = { solo: 1, duo: 2, trio: 3, quad: 4 };
  const SEATS = TABLES.solo;
  // 单人局的第三席有两位机器轮着来：小潮，或看重寓意的阿远（guest）
  const GUEST = SEATS.map((s, i) => (i === 2 ? seat('阿远', 'ai', '◆') : s));
  // 多人局可以改称呼。引号、尖括号一律去掉，界面可直接拼进页面
  const cleanName = (s) => Array.from(String(s === undefined || s === null ? '' : s).replace(/[<>&"'`\s\u0000-\u001f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '')).slice(0, 4).join('');
  // 空着、和机器同名、或几个人重名的，都换回甲乙丙丁里还没人用的一个
  function cleanNames(list, n) {
    const own = Array.from({ length: n || 2 }, (_, i) => cleanName(list && list[i])), spare = ['甲', '乙', '丙', '丁'];
    const out = own.map((x, i) => (!x || x === '阿灯' || x === '石头' || own.some((y, k) => k !== i && y === x) ? null : x));
    out.forEach((x, i) => { if (x === null) out[i] = [spare[i], ...spare].find((y) => !out.includes(y)); });
    return out;
  }
  function seatsOf(mode, names, guest) {
    if (guest && mode === 'solo') return GUEST;
    const t = isMode(mode) ? TABLES[mode] : SEATS; let k = 0;
    return t !== SEATS && names ? t.map((s) => (s.kind === 'ai' ? s : Object.assign({}, s, { name: names[k++] }))) : t;
  }

  const HAND = 4, EMPTY = () => [null, null, null, null];

  // team：双人局里甲乙一队，合计分对阿灯和石头的合计分。计分规则不变
  const TEAMS = [[0, 2], [1, 3]], sides = (scores) => TEAMS.map((t) => t.reduce((n, i) => n + scores[i], 0));
  const kindOf = (st) => (st.team ? 'team' : st.mode);

  // 机器水平只在不是“普通”时才记进局面，旧存档因此就是普通
  const LEVELS = ['easy', 'mid', 'hard'], levelOf = (st) => st.level || 'mid', extra = (l) => (l === 'easy' || l === 'hard' ? { level: l } : {});

  // 选了主题：本局用得到的那几张里先放主题图，不够再掺别的，然后打散。同种子同主题结果一致
  function stack(seed, theme, rounds) {
    const r = shuffle(D.CARDS.map((c) => c.id), seed); if (!theme) return r;
    const need = SEATS.length * (HAND + rounds - 1), own = r.list.filter((c) => D.inTheme(theme, c)), all = own.concat(r.list.filter((c) => !own.includes(c)));
    const top = shuffle(all.slice(0, need), r.rng); return { list: top.list.concat(all.slice(need)), rng: top.rng };
  }

  function newGame(seed, gameId, mode, names, rounds, team, level, theme, guest) {
    seed = seed >>> 0; rounds = D.ROUND_CHOICES.includes(rounds) ? rounds : D.ROUNDS; theme = D.isTheme(theme) ? theme : null;
    const r = stack(seed, theme, rounds); if (!isMode(mode)) mode = 'solo';
    return Object.assign(mode !== 'solo' ? { names: cleanNames(names, PEOPLE[mode]) } : {}, mode === 'duo' && team ? { team: true } : {}, extra(level), theme ? { theme } : {}, guest && mode === 'solo' ? { guest: true } : {}, {
      gameId: gameId || 'g' + seed.toString(36), seed, mode, rng: r.rng,
      round: 1, rounds, phase: 'compose', speaker: 0, seq: 0,
      hands: SEATS.map((_, i) => r.list.slice(i * HAND, i * HAND + HAND)), deck: r.list.slice(SEATS.length * HAND),
      drafts: EMPTY(), line: null, subs: EMPTY(), // subs[席位] = 图号
      order: null,       // order[牌面编号] = 作者席位，揭晓前只有裁判知道
      votes: EMPTY(),    // votes[席位] = 牌面编号
      scores: [0, 0, 0, 0], history: []
    });
  }

  // 还欠一次确认的席位
  function pending(st) {
    const others = SEATS.map((_, i) => i).filter((i) => i !== st.speaker);
    if (st.phase === 'compose') return [st.speaker];
    if (st.phase === 'submit') return others.filter((i) => st.subs[i] === null);
    if (st.phase === 'vote') return others.filter((i) => st.votes[i] === null);
    return [];
  }

  /* 两段计分。votedFor[席位] = 所投图的作者席位，说书人为 null。
     猜中／基础：全中或全错时说书人 0、其余各 2；部分命中时说书人和猜中者各 3。
     诱饵：非说书人每得一票另加 1。 */
  function score(speaker, votedFor) {
    const voters = votedFor.map((_, i) => i).filter((i) => i !== speaker);
    const hits = voters.filter((i) => votedFor[i] === speaker).length;
    const outcome = hits === 0 ? 'none' : hits === voters.length ? 'all' : 'some';
    const rows = votedFor.map((to, i) => {
      const hit = i !== speaker && to === speaker;
      const base = outcome === 'some' ? (i === speaker || hit ? 3 : 0) : i === speaker ? 0 : 2;
      const lure = i === speaker ? 0 : voters.filter((v) => votedFor[v] === i).length;
      return { hit, base, lure, total: base + lure };
    });
    return { outcome, hits, rows };
  }

  /* 该把手机给哪位真人。正拿着的人优先，少传一次。交图从出题人的下一位顺着坐次传，投票再倒着传回来，
     这样多半只递给邻座，最后拿到手机的常是下一轮的出题人。 */
  function nextHuman(st, holder) {
    const t = seatsOf(st.mode), far = (i) => (i - st.speaker + 4) % 4, w = pending(st).filter((i) => t[i].kind === 'human').sort((a, b) => far(a) - far(b));
    return !w.length ? null : w.includes(holder) ? holder : st.phase === 'vote' ? w[w.length - 1] : w[0];
  }

  /* 接过手机的这位要连着做哪几步，做完交给谁。交接页拿来提前说清楚。table：投票时放桌上一起指，不传手机。
     then：下一位的席位；'table' 是放到桌上；null 是大家一起看结果。 */
  function stint(st, seat, table) {
    const after = (phase, patch) => nextHuman(Object.assign({}, st, { phase }, patch), null), fill = (l) => l.map((x, i) => (i === seat ? 0 : x));
    if (st.phase === 'compose') return { steps: ['compose'], then: after('submit') };
    if (st.phase === 'vote') return { steps: ['vote'], then: after('vote', { votes: fill(st.votes) }) };
    const more = after('submit', { subs: fill(st.subs) });
    if (more !== null) return { steps: ['submit'], then: more };
    return table ? { steps: ['submit'], then: 'table' } : { steps: ['submit', 'vote'], then: after('vote', { votes: fill(st.votes) }) };
  }

  /* 这句话能不能配这张图。题库句看关联；自写句在真人各算各分的多人局随便写，单人局和合作局（team）至少一个词要和图沾边，
     否则机器全凭乱猜，反而最容易“部分猜中”，成了稳赚的漏洞。 */
  const KINDS = D.KINDS;
  const touches = (card, line) => KINDS.flatMap((k) => line.tags[k].filter((x) => D.cardById[card].tags[k].includes(x)));
  const free = (kind) => kind !== 'solo' && kind !== 'team';
  function fits(mode, card, id) {
    const l = D.lineOf(id);
    return !!l && (l.cards ? l.cards.includes(card) : free(mode) || touches(card, l).length > 0);
  }

  /* 两席之间的默契：各自出题时被对方猜中几次，交的诱饵又骗到对方几次。asked 是双方合计的机会数。 */
  function bond(history, a, b) {
    const one = (from, to) => {
      const said = history.filter((h) => h.speaker === from), other = history.filter((h) => h.speaker !== from && h.speaker !== to), votedFor = (h) => h.options[h.votes[to]].author;
      return { asked: said.length, read: said.filter((h) => votedFor(h) === from).length, fooled: other.filter((h) => votedFor(h) === from).length };
    };
    const ab = one(a, b), ba = one(b, a);
    return { ab, ba, asked: ab.asked + ba.asked, read: ab.read + ba.read };
  }

  /* 多人局的小奖：谁猜中得最多，谁的诱饵骗到的票最多。并列都算，一次也没有就空着。 */
  function honours(history) {
    const top = (f) => { const n = SEATS.map((_, i) => history.reduce((s, h) => s + f(h, i), 0)), m = Math.max(0, ...n); return { n: m, who: m ? SEATS.map((_, i) => i).filter((i) => n[i] === m) : [] }; };
    return { guess: top((h, i) => (h.rows[i].hit ? 1 : 0)), lure: top((h, i) => h.rows[i].lure) };
  }

  /* 本局瞬间：骗到票最多的一张诱饵（至少两票），和只有一个人看懂的一轮。并列取先出现的，没有就是 null。 */
  function moments(history) {
    let decoy = null, only = null;
    for (const h of history) {
      h.rows.forEach((r, i) => { if (r.lure >= 2 && (!decoy || r.lure > decoy.n)) decoy = { round: h.round, seat: i, n: r.lure, card: h.options.find((o) => o.author === i).card, line: h.line }; });
      if (h.hits === 1 && !only) only = { round: h.round, speaker: h.speaker, seat: h.rows.findIndex((r) => r.hit), card: h.options.find((o) => o.author === h.speaker).card, line: h.line };
    }
    return { decoy, only };
  }

  const SAY_MAX = 30, sayable = (x) => typeof x === 'string' && x === D.cleanLine(x) && x !== '' && Array.from(x).length <= SAY_MAX;
  // 每个动作携带局号与动作序号：旧回调、连点和跨局点击一律拒绝，且不改动局面
  function act(st, a) {
    const no = (error) => ({ ok: false, state: st, error });
    if (a.gameId !== st.gameId) return no('stale-game');
    if (a.seq !== st.seq) return no('stale-seq');
    const done = (patch) => ({ ok: true, state: Object.assign({}, st, patch, { seq: st.seq + 1 }) });
    const put = (list, v) => list.map((x, i) => (i === a.seat ? v : x));

    if (a.type === 'next') {
      if (st.phase !== 'reveal') return no('wrong-phase');
      if (!SEATS[a.seat] || seatsOf(st.mode)[a.seat].kind !== 'human') return no('wrong-seat');
      if (st.round >= st.rounds) return done({ phase: 'over' });
      const speaker = (st.speaker + 1) % SEATS.length, deck = st.deck.slice(), hands = st.hands.map((h) => h.slice());
      if (deck.length >= SEATS.length) for (let i = 0; i < SEATS.length; i++) hands[(speaker + i) % SEATS.length].push(deck.shift());
      return done({ phase: 'compose', round: st.round + 1, speaker, deck, hands, drafts: EMPTY(), line: null, subs: EMPTY(), order: null, votes: EMPTY() });
    }

    // 揭晓后给一张图盖“最妙”章，再点一次撤掉。只留念，不计分
    if (a.type === 'gem') {
      if (st.phase !== 'reveal') return no('wrong-phase');
      if (!SEATS[a.seat] || seatsOf(st.mode)[a.seat].kind !== 'human') return no('wrong-seat');
      if (![0, 1, 2, 3].includes(a.no)) return no('no-such-card');
      const h = Object.assign({}, st.history[st.round - 1]);
      if (h.gem === a.no) delete h.gem; else h.gem = a.no;
      return done({ history: st.history.slice(0, -1).concat(h) });
    }

    // 揭晓后记下这轮聊到的一句话，清空就撤掉。只留念，不计分
    if (a.type === 'say') {
      if (st.phase !== 'reveal') return no('wrong-phase');
      if (!SEATS[a.seat] || seatsOf(st.mode)[a.seat].kind !== 'human') return no('wrong-seat');
      const h = Object.assign({}, st.history[st.round - 1]), text = D.cleanLine(a.text);
      if (!sayable(text) && text) return no('too-long');
      if (text) h.say = text; else delete h.say;
      return done({ history: st.history.slice(0, -1).concat(h) });
    }

    if (!['compose', 'submit', 'vote'].includes(st.phase)) return no('wrong-phase');
    if (!pending(st).includes(a.seat)) return no('wrong-seat'); // 含重复交图、改票、说书人投票
    const draft = st.drafts[a.seat];
    switch (a.type) {
      case 'draft': {
        if (st.phase === 'vote') {
          if (![0, 1, 2, 3].includes(a.no)) return no('no-such-card');
          if (st.order[a.no] === a.seat) return no('self-vote');
          return done({ drafts: put(st.drafts, { no: a.no }) });
        }
        if (!st.hands[a.seat].includes(a.card)) return no('not-in-hand');
        if (st.phase === 'submit') return done({ drafts: put(st.drafts, { card: a.card }) });
        if (!fits(kindOf(st), a.card, a.line)) return no('line-mismatch');
        if (st.history.some((h) => h.line === a.line)) return no('line-used'); // 一局里每句只用一次
        return done({ drafts: put(st.drafts, { card: a.card, line: a.line }) });
      }
      case 'clear':
        return draft ? done({ drafts: put(st.drafts, null) }) : no('no-draft');
      case 'lock': {
        if (!draft) return no('no-draft');
        const patch = { drafts: put(st.drafts, null) };
        if (st.phase === 'vote') {
          patch.votes = put(st.votes, draft.no);
          if (pending(st).length === 1) settle(st, patch);
          return done(patch);
        }
        patch.hands = st.hands.map((h, i) => (i === a.seat ? h.filter((c) => c !== draft.card) : h));
        patch.subs = put(st.subs, draft.card);
        if (st.phase === 'compose') { patch.line = draft.line; patch.phase = 'submit'; }
        else if (pending(st).length === 1) { // 收齐：混洗后只剩编号
          const r = shuffle([0, 1, 2, 3], st.rng);
          patch.order = r.list; patch.rng = r.rng; patch.phase = 'vote';
        }
        return done(patch);
      }
      default:
        return no('unknown-action');
    }
  }
  function settle(st, patch) {
    const res = score(st.speaker, patch.votes.map((n) => (n === null ? null : st.order[n])));
    patch.phase = 'reveal';
    patch.scores = st.scores.map((x, i) => x + res.rows[i].total);
    patch.history = st.history.concat({
      round: st.round, speaker: st.speaker, line: st.line, votes: patch.votes, scores: patch.scores,
      options: st.order.map((author) => ({ card: st.subs[author], author })), outcome: res.outcome, hits: res.hits, rows: res.rows
    });
  }

  // 席位视图：公开信息 + 本席私有信息。投票期间牌面只标出本人那张，不含作者映射与他人的票。
  function viewFor(st, seat) {
    const waiting = pending(st);
    return JSON.parse(JSON.stringify({
      level: st.level, guest: st.guest, gameId: st.gameId, mode: st.mode, round: st.round, rounds: st.rounds, phase: st.phase, speaker: st.speaker, seq: st.seq, seat,
      handCounts: st.hands.map((h) => h.length), scores: st.scores, history: st.history,
      waiting, canAct: waiting.includes(seat),
      publicLine: st.line, hand: st.hands[seat], draft: st.drafts[seat], myCard: st.subs[seat],
      options: st.order ? st.order.map((author) => ({ card: st.subs[author], mine: author === seat })) : null,
      myVote: st.votes[seat]
    }));
  }

  /* 从存档恢复：重算能重算的一切，任何一处对不上就返回 null，不带着坏局面继续。
     唯独图句关联从宽：题库改版会换句、换标签，旧局里已经寄出的句子只要还查得到就认，不让玩家丢局。 */
  const known = (mode, id) => { const l = D.lineOf(id); return !!l && (!!l.cards || free(mode) || KINDS.some((k) => l.tags[k].length > 0)); };
  function restore(x) {
    try {
      const sameSet = (a, b) => a.length === b.length && new Set(a).size === a.length && a.every((i) => b.includes(i));
      const need = (c) => { if (!c) throw new Error('存档无效'); };
      const size = x.deck.length + 16 + 4 * (x.round - 1); need(D.DECKS.includes(size)); // 开局时图库有多少张，就按那时的图核对
      const ids = D.CARDS.slice(0, size).map((c) => c.id), PHASES = ['compose', 'submit', 'vote', 'reveal', 'over'], four = [0, 1, 2, 3];
      need(typeof x.gameId === 'string' && isMode(x.mode) && PHASES.includes(x.phase) && D.ROUND_CHOICES.includes(x.rounds));
      need(x.team === undefined || (x.team === true && x.mode === 'duo')); const kind = kindOf(x);
      need(x.level === undefined || x.level === 'easy' || x.level === 'hard'); need(x.theme === undefined || D.isTheme(x.theme)); need(x.guest === undefined || (x.guest === true && x.mode === 'solo'));
      need(x.week === undefined || (D.weekly.isWeek(x.week) && x.mode === 'solo' && x.rounds === 4 && x.level === undefined && !!x.theme)); // 每周梦境的局
      need([x.seed, x.rng, x.seq].every((n) => Number.isInteger(n) && n >= 0) && Number.isInteger(x.round) && x.round >= 1 && x.round <= x.rounds);
      const settled = x.phase === 'reveal' || x.phase === 'over', drawn = x.phase !== 'compose' && x.phase !== 'submit';
      need(x.speaker === (x.round - 1) % 4 && x.history.length === x.round - (settled ? 0 : 1) && (x.phase !== 'over' || x.round === x.rounds));
      for (const k of ['hands', 'drafts', 'subs', 'votes', 'scores']) need(Array.isArray(x[k]) && x[k].length === 4);
      // 整副图不多不少：手牌、牌堆、本轮已交、往轮用过
      const played = x.history.slice(0, x.round - 1).flatMap((h) => h.options.map((o) => o.card));
      need(sameSet([...x.hands.flat(), ...x.deck, ...x.subs.filter((c) => c !== null), ...played], ids));
      four.forEach((i) => need(x.hands[i].length + (x.subs[i] === null ? 0 : 1) === HAND));
      need(x.phase === 'compose' ? x.line === null && x.subs.every((c) => c === null) : x.subs[x.speaker] !== null && known(kind, x.line));
      need(drawn ? sameSet(x.order, four) && x.subs.every((c) => c !== null) : x.order === null && x.votes.every((v) => v === null));
      x.votes.forEach((v, i) => need(v === null ? !settled || i === x.speaker : four.includes(v) && i !== x.speaker && x.order[v] !== i));
      let total = [0, 0, 0, 0];
      const history = x.history.map((h, k) => {
        need(h.round === k + 1 && h.speaker === k % 4 && sameSet(h.options.map((o) => o.author), four) && h.options.every((o) => D.cardById[o.card]) && known(kind, h.line));
        h.votes.forEach((v, i) => need(i === h.speaker ? v === null : four.includes(v) && h.options[v].author !== i));
        const res = score(h.speaker, h.votes.map((v) => (v === null ? null : h.options[v].author)));
        total = total.map((n, i) => n + res.rows[i].total);
        need(h.gem === undefined || four.includes(h.gem)); need(h.say === undefined || sayable(h.say));
        return Object.assign({ round: h.round, speaker: h.speaker, line: h.line, votes: h.votes, scores: total, options: h.options, outcome: res.outcome, hits: res.hits, rows: res.rows }, h.gem === undefined ? {} : { gem: h.gem }, h.say === undefined ? {} : { say: h.say });
      });
      if (settled) need(JSON.stringify(history[x.round - 1].votes) === JSON.stringify(x.votes));
      need(total.every((n, i) => n === x.scores[i]));
      const st = JSON.parse(JSON.stringify(Object.assign({}, x, { history, drafts: EMPTY() }, x.mode !== 'solo' ? { names: cleanNames(x.names, PEOPLE[x.mode]) } : {})));
      // 草稿重新走一遍裁判，不合法就丢掉
      x.drafts.forEach((d, i) => {
        if (!d) return;
        const r = act(st, Object.assign({ type: 'draft', seat: i, gameId: st.gameId, seq: st.seq }, d));
        if (r.ok) st.drafts[i] = r.state.drafts[i];
      });
      return st;
    } catch (e) { return null; }
  }

  D.engine = { bond, honours, moments, SAY_MAX, free, isMode, PEOPLE, nextHuman, stint, sides, kindOf, LEVELS, levelOf, SEATS, seatsOf, cleanNames, restore, nextRandom, shuffle, newGame, pending, score, act, viewFor, touches, fits, stack };
})(typeof window !== 'undefined' ? window : globalThis);
