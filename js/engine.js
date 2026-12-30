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

  function newGame(seed, gameId) {
    seed = seed >>> 0;
    const r = shuffle(D.CARDS.map((c) => c.id), seed);
    const hands = SEATS.map((_, i) => r.list.slice(i * 4, i * 4 + 4));
    return {
      gameId: gameId || 'g' + seed.toString(36), seed, rng: r.rng,
      round: 1, phase: 'compose', speaker: 0, seq: 0,
      hands, deck: r.list.slice(16), draft: null, submission: null
    };
  }

  // 每个动作携带局号与动作序号：旧回调、连点和跨局点击一律拒绝，且不改动局面
  function act(st, a) {
    const no = (error) => ({ ok: false, state: st, error });
    if (a.gameId !== st.gameId) return no('stale-game');
    if (a.seq !== st.seq) return no('stale-seq');
    if (st.phase !== 'compose') return no('wrong-phase');
    if (a.seat !== st.speaker) return no('wrong-seat');
    const done = (patch) => ({ ok: true, state: Object.assign({}, st, patch, { seq: st.seq + 1 }) });
    switch (a.type) {
      case 'draft': {
        if (!st.hands[a.seat].includes(a.card)) return no('not-in-hand');
        const line = D.lineById[a.line];
        if (!line || !line.cards.includes(a.card)) return no('line-mismatch');
        return done({ draft: { card: a.card, line: a.line } });
      }
      case 'clear':
        return st.draft ? done({ draft: null }) : no('no-draft');
      case 'lock': {
        if (!st.draft) return no('no-draft');
        const hands = st.hands.map((h, i) => (i === a.seat ? h.filter((c) => c !== st.draft.card) : h.slice()));
        return done({ hands, submission: st.draft, draft: null, phase: 'locked' });
      }
      default:
        return no('unknown-action');
    }
  }

  // 席位视图：公开信息 + 本席私有信息。草稿与锁定的图只有本人可见。
  function viewFor(st, seat) {
    const mine = seat === st.speaker;
    return {
      gameId: st.gameId, round: st.round, phase: st.phase, speaker: st.speaker, seq: st.seq, seat,
      handCounts: st.hands.map((h) => h.length),
      publicLine: st.submission ? st.submission.line : null,
      hand: st.hands[seat].slice(),
      draft: mine && st.draft ? Object.assign({}, st.draft) : null,
      myCard: mine && st.submission ? st.submission.card : null
    };
  }

  D.engine = { SEATS, nextRandom, shuffle, newGame, act, viewFor };
})(typeof window !== 'undefined' ? window : globalThis);
