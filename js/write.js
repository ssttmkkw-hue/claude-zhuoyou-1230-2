/* 同图异梦：大家看同一张图，各写一句，写完一起亮出来猜是谁写的。没有分数，也不分输赢。
   一本三张图。座位和牌局相同：人不够时，机器从题库里挑一句凑满四句。纯函数，不碰界面和存储。 */
(function (root) {
  'use strict';
  const D = root.Dream, X = D.engine;
  const PAGES = 3, FOUR = [0, 1, 2, 3], PHASES = ['write', 'guess', 'open', 'over'];
  const seatsOf = (b) => X.seatsOf(b.mode, b.names);
  // 图的顺序只由种子和主题决定
  const deckOf = (b) => X.stack(b.seed, b.theme, 4).list;
  const cardOf = (b) => b.card || deckOf(b)[b.at]; // 发出来的图记在册子里，以后主题图卡变了也还是这一张
  // 机器挑句：从这张图的题库句里，按各自的偏好排，前三句里按种子取一句。本册用过的、牵强的都不要；贴合度排不进图库前四成的，有别的可选时也不要
  function botLine(b, card, seat, taken) {
    const all = D.linesFor(card).map((l) => l.id).filter((id) => !taken.includes(id)), fair = all.filter((id) => !D.isLoose(card, id)), near = fair.filter((id) => D.ai.percentile(card, id) >= 0.6), n = (id) => D.ai.fit(card, id, D.ai.TASTE[seat]);
    const top = (near.length ? near : fair.length ? fair : all).sort((x, y) => n(y) - n(x) || (x < y ? -1 : 1)).slice(0, 3);
    return top[Math.floor(X.nextRandom((b.seed ^ Math.imul(b.at * 8 + seat + 1, 0x9e3779b1)) >>> 0).value * top.length)];
  }
  // 翻到一张新图：机器先写好，真人的位置空着
  function turnTo(b, at) {
    const x = Object.assign({}, b, { at, phase: 'write', lines: [null, null, null, null], draft: '', order: null, card: undefined }), card = (x.card = cardOf(x)), taken = b.pages.flatMap((p) => p.lines);
    seatsOf(b).forEach((s, i) => { if (s.kind === 'ai') { x.lines[i] = botLine(x, card, i, taken); taken.push(x.lines[i]); } });
    return x;
  }
  function create(seed, id, mode, names, theme) {
    if (!X.isMode(mode)) mode = 'solo';
    return turnTo(Object.assign({ id, seed: seed >>> 0, mode, seq: 0, pages: [] }, mode === 'solo' ? {} : { names: X.cleanNames(names, X.PEOPLE[mode]) }, D.isTheme(theme) ? { theme } : {}), 0);
  }
  // 四句的先后按种子打乱。第一位真人的句子不和上一张落在同一个位置，免得一眼认出
  function mix(b) {
    const me = seatsOf(b).findIndex((s) => s.kind === 'human'), last = b.pages.length ? b.pages[b.pages.length - 1].order.indexOf(me) : -1;
    for (let r = { rng: (b.seed ^ Math.imul(b.at + 1, 0x85ebca6b)) >>> 0 }; ;) { r = X.shuffle(FOUR, r.rng); if (r.list.indexOf(me) !== last) return r.list; }
  }
  const next = (b) => { const i = b.phase === 'write' ? b.lines.indexOf(null) : -1; return i < 0 ? null : i; }; // 轮到谁写
  const fresh = (b) => b.phase === 'write' && next(b) === seatsOf(b).findIndex((s) => s.kind === 'human'); // 还没有真人写过，图可以换
  const lineFor = (text) => { const id = 'w:' + D.cleanLine(text); return D.lineOf(id) ? id : null; };
  const same = (a, b) => D.lineOf(a).text === D.lineOf(b).text;

  /* 动作：draft 存草稿；swap 换一张图；write 写好了；open 揭开是谁写的；gem 盖章或撤掉；next 下一张。不合规的原样退回并说明原因 */
  function act(b, a) {
    const no = (error) => ({ ok: false, book: b, error }), done = (x) => ({ ok: true, book: Object.assign({}, b, x, { seq: b.seq + 1 }) });
    if (a.seq !== b.seq) return no('stale-seq');
    if (a.type === 'draft') return b.phase === 'write' ? done({ draft: Array.from(D.cleanLine(a.text)).slice(0, D.OWN_MAX).join('') }) : no('wrong-phase');
    if (a.type === 'swap') return !fresh(b) ? no('wrong-phase') : b.at + PAGES - b.pages.length >= D.CARDS.length ? no('no-more') : done(Object.assign(turnTo(b, b.at + 1), { draft: b.draft }));
    if (a.type === 'write') {
      const i = next(b), line = lineFor(a.text); if (i === null) return no('wrong-phase'); if (!line) return no('bad-line');
      const lines = b.lines.map((x, k) => (k === i ? line : x));
      if (lines.includes(null)) return done({ lines, draft: '' });
      return done({ lines, draft: '', phase: 'guess', order: mix(b) });
    }
    if (a.type === 'open') return b.phase === 'guess' ? done({ phase: 'open', pages: b.pages.concat({ card: cardOf(b), lines: b.lines, order: b.order }) }) : no('wrong-phase');
    if (a.type === 'gem') {
      if (b.phase !== 'open' || !FOUR.includes(a.no)) return no('wrong-phase');
      const p = Object.assign({}, b.pages[b.pages.length - 1]); if (p.gem === a.no) delete p.gem; else p.gem = a.no;
      return done({ pages: b.pages.slice(0, -1).concat(p) });
    }
    if (a.type === 'next') return b.phase !== 'open' ? no('wrong-phase') : b.pages.length >= PAGES ? done({ phase: 'over' }) : done(turnTo(b, b.at + 1));
    return no('unknown-action');
  }

  // 有没有两个人写出一模一样的句子，按座位返回；没有就是空的
  const twins = (p) => FOUR.filter((i) => FOUR.some((k) => k !== i && same(p.lines[i], p.lines[k])));

  const int = (n) => Number.isInteger(n) && n >= 0, perm = (o) => Array.isArray(o) && o.length === 4 && FOUR.every((i) => o.includes(i)), need = (c) => { if (!c) throw new Error('存档无效'); };
  // 句子是谁写的要对得上：机器只会用题库句，人只会自己写
  const lineBy = (seats) => (id, i) => { const l = D.lineOf(id); return !!l && (seats[i].kind === 'ai') === !!l.cards; };
  const readPages = (pages, line) => pages.map((p) => { need(D.cardById[p.card] && p.lines.length === 4 && p.lines.every(line) && perm(p.order) && (p.gem === undefined || FOUR.includes(p.gem))); return Object.assign({ card: p.card, lines: p.lines.slice(), order: p.order.slice() }, p.gem === undefined ? {} : { gem: p.gem }); });

  /* 书架：写完的册子整本留着，新的在前，只留最近几本。坏的略过，一样的只留一本。每本 { id, day, mode, names, pages } */
  const SHELF = 20;
  function readShelf(raw) {
    const out = [];
    for (const x of Array.isArray(raw) ? raw : []) try {
      need(typeof x.id === 'string' && X.isMode(x.mode) && x.pages.length === PAGES && !out.some((o) => o.id === x.id));
      const names = x.mode === 'solo' ? undefined : X.cleanNames(x.names, X.PEOPLE[x.mode]);
      out.push(Object.assign({ id: x.id, day: /^\d{4}-\d\d-\d\d$/.test(x.day) ? x.day : '', mode: x.mode, pages: readPages(x.pages, lineBy(X.seatsOf(x.mode, names))) }, names ? { names } : {}));
    } catch (e) { /* 坏的略过 */ }
    return out.slice(0, SHELF);
  }
  const shelve = (raw, b, day) => { const l = readShelf(raw); return b.phase !== 'over' || l.some((x) => x.id === b.id) ? l : readShelf([Object.assign({}, b, { day })].concat(l)); };

  // 读存档：格式、句子、图都对得上才认
  function restore(x) {
    try {
      need(typeof x.id === 'string' && X.isMode(x.mode) && PHASES.includes(x.phase) && [x.seed, x.at, x.seq].every(int) && x.at < D.CARDS.length && (x.theme === undefined || D.isTheme(x.theme)) && typeof x.draft === 'string');
      const seats = X.seatsOf(x.mode, X.cleanNames(x.names, X.PEOPLE[x.mode])), line = lineBy(seats), settled = x.phase === 'open' || x.phase === 'over';
      need(Array.isArray(x.pages) && x.pages.length <= PAGES && (settled ? x.pages.length > 0 : x.pages.length < PAGES) && (x.phase !== 'over' || x.pages.length === PAGES));
      const pages = readPages(x.pages, line); need(x.card === undefined || D.cardById[x.card]);
      need(x.lines.length === 4 && x.lines.every((l, i) => (l === null ? x.phase === 'write' && seats[i].kind === 'human' : line(l, i))));
      need(x.phase === 'write' ? x.lines.includes(null) && x.order === null : perm(x.order));
      const b = JSON.parse(JSON.stringify(Object.assign({ id: x.id, seed: x.seed, mode: x.mode, seq: x.seq, pages, at: x.at, card: x.card || cardOf(x), phase: x.phase, lines: x.lines, draft: Array.from(D.cleanLine(x.draft)).slice(0, D.OWN_MAX).join(''), order: x.order }, x.mode === 'solo' ? {} : { names: X.cleanNames(x.names, X.PEOPLE[x.mode]) }, x.theme ? { theme: x.theme } : {})));
      // 旧存档没记图。主题图卡改过之后，按种子翻出来的可能不是当时那张：机器的句子配不上就把这一张重发，写完的几张不动
      const lost = !x.card && !settled && b.lines.some((l, i) => l && seats[i].kind === 'ai' && !D.lineOf(l).cards.includes(b.card));
      return lost ? Object.assign(turnTo(b, b.at), { draft: b.draft }) : b;
    } catch (e) { return null; }
  }

  // 写不出来时的引子，点一下换一个
  const HINTS = ['画面外面，还有谁？', '下一秒会发生什么？', '画里的人心里在想什么？', '这让你想起哪一天？', '给这张图起个名字。', '画里要是有声音，是什么声音？', '替画里的一样东西说句话。', '这是谁做的梦？', '把它写成一条短信。', '如果这是故事的最后一页呢？'];
  // 揭开以后聊什么
  const TALKS = ['哪一句让你重新看了一眼这张图？', '有没有哪一句，你也差点写出来？', '哪两句放在一起，像同一个故事？', '哪一句最像写它的人？', '同一张图，你们先看到的是同一处吗？'];
  D.write = { PAGES, SHELF, readShelf, shelve, create, act, next, fresh, cardOf, seatsOf, lineFor, twins, restore, HINTS, TALKS };
})(typeof window !== 'undefined' ? window : globalThis);
