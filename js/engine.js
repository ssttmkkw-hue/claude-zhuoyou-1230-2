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

  const SEATS = [
    { name: '你', kind: 'human', mark: '●' },
    { name: '阿灯', kind: 'ai', mark: '▲' },
    { name: '小潮', kind: 'ai', mark: '◆' },
    { name: '石头', kind: 'ai', mark: '■' }
  ];

  const HAND = 4, EMPTY = () => [null, null, null, null];

  function newGame(seed, gameId) {
    seed = seed >>> 0;
    const r = shuffle(D.CARDS.map((c) => c.id), seed);
    return {
      gameId: gameId || 'g' + seed.toString(36), seed, rng: r.rng,
      round: 1, rounds: D.ROUNDS, phase: 'compose', speaker: 0, seq: 0,
      hands: SEATS.map((_, i) => r.list.slice(i * HAND, i * HAND + HAND)), deck: r.list.slice(SEATS.length * HAND),
      drafts: EMPTY(), line: null, subs: EMPTY(), // subs[席位] = 图号
      order: null,       // order[牌面编号] = 作者席位，揭晓前只有裁判知道
      votes: EMPTY(),    // votes[席位] = 牌面编号
      scores: [0, 0, 0, 0], history: []
    };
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

  // 每个动作携带局号与动作序号：旧回调、连点和跨局点击一律拒绝，且不改动局面
  function act(st, a) {
    const no = (error) => ({ ok: false, state: st, error });
    if (a.gameId !== st.gameId) return no('stale-game');
    if (a.seq !== st.seq) return no('stale-seq');
    const done = (patch) => ({ ok: true, state: Object.assign({}, st, patch, { seq: st.seq + 1 }) });
    const put = (list, v) => list.map((x, i) => (i === a.seat ? v : x));

    if (a.type === 'next') {
      if (st.phase !== 'reveal') return no('wrong-phase');
      if (!SEATS[a.seat] || SEATS[a.seat].kind !== 'human') return no('wrong-seat');
      if (st.round >= st.rounds) return done({ phase: 'over' });
      const speaker = (st.speaker + 1) % SEATS.length, deck = st.deck.slice(), hands = st.hands.map((h) => h.slice());
      if (deck.length >= SEATS.length) for (let i = 0; i < SEATS.length; i++) hands[(speaker + i) % SEATS.length].push(deck.shift());
      return done({ phase: 'compose', round: st.round + 1, speaker, deck, hands, drafts: EMPTY(), line: null, subs: EMPTY(), order: null, votes: EMPTY() });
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
        const line = D.lineById[a.line];
        if (!line || !line.cards.includes(a.card)) return no('line-mismatch');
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
      gameId: st.gameId, round: st.round, rounds: st.rounds, phase: st.phase, speaker: st.speaker, seq: st.seq, seat,
      handCounts: st.hands.map((h) => h.length), scores: st.scores, history: st.history,
      waiting, canAct: waiting.includes(seat),
      publicLine: st.line, hand: st.hands[seat], draft: st.drafts[seat], myCard: st.subs[seat],
      options: st.order ? st.order.map((author) => ({ card: st.subs[author], mine: author === seat })) : null,
      myVote: st.votes[seat]
    }));
  }

  D.engine = { SEATS, nextRandom, shuffle, newGame, pending, score, act, viewFor };
})(typeof window !== 'undefined' ? window : globalThis);
