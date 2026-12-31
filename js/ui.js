/* 界面：只读席位视图，所有改动经裁判 act()。 */
(function () {
  'use strict';
  const D = window.Dream, X = D.engine;
  const $ = (id) => document.getElementById(id);
  const app = $('app'), preview = $('preview'), confirmBox = $('confirm'), menuBox = $('menu');
  const GUARD = 350, NEAR = 30; // 换屏后，离上一下不到 350 毫秒、又落在附近（30 像素内）的点击算双击，不作数；点别处照常响应

  // me：此刻看着屏幕的席位。多人局里没人接手时为 null，只能画交接页或公开页。
  let game = null, paused = null, away = false, me = 0, shown = 0, changedAt = -1, lastSlip = { id: '', at: 0 }, lastTap = { x: -99, y: -99, at: -999 };
  const now = () => performance.now();
  const guard = () => { changedAt = now(); }; // 只记换屏时刻。间隔按手指点下的时间算，弹层的 close 事件晚到也不会误吞下一次点击
  const seats = () => X.seatsOf(game && game.mode, game && game.names, game && game.guest);
  const isHuman = (i) => seats()[i].kind === 'human';
  const view = () => (daily ? dailyView() : lesson ? lessonView() : atTable() ? tableView() : X.viewFor(game, me === null ? 0 : me));
  const turn = () => (atTable() ? null : X.nextHuman(game, me)); // 轮到哪位真人
  // party：几个人共用一部手机，要传机；crowd：其中三人、四人的局
  const party = () => !!game && game.mode !== 'solo', crowd = () => !!game && X.PEOPLE[game.mode] > 2;
  const humans = () => seats().map((_, i) => i).filter(isHuman), bots = () => seats().some((s) => s.kind === 'ai');
  const covered = () => party() && me === null && turn() !== null;

  /* 存档：每个有效动作后写一次。写不进去就提示，照常在内存里玩。 */
  const KEY = 'dream-mailbox-1', NAMES = 'dream-mailbox-names';
  const names = (n) => { try { return X.cleanNames(JSON.parse(localStorage.getItem(NAMES)), n); } catch (e) { return X.cleanNames(null, n); } };
  const PARTY = 'dream-mailbox-party', PARTY_NAME = { duo: '双人', trio: '三人', quad: '四人' };
  let people = 'duo'; // 多人同机上次选的是几个人
  try { const x = localStorage.getItem(PARTY); if (Object.keys(PARTY_NAME).includes(x)) people = x; } catch (e) { /* 用默认 */ }
  const ROUNDS = 'dream-mailbox-rounds';
  let rounds = D.ROUNDS; // 首页选的局长，下次打开还记得
  try { const n = Number(localStorage.getItem(ROUNDS)); if (D.ROUND_CHOICES.includes(n)) rounds = n; } catch (e) { /* 用默认 */ }
  const TEAM = 'dream-mailbox-team';
  let team = false; // 双人局上次选的是不是“两人一队”
  try { team = localStorage.getItem(TEAM) === '1'; } catch (e) { /* 用默认 */ }
  const LEVEL = 'dream-mailbox-level', LEVEL_NAME = { easy: '新手', mid: '普通', hard: '老手' };
  let level = 'mid'; // 机器水平，也记住上次选的
  try { const x = localStorage.getItem(LEVEL); if (X.LEVELS.includes(x)) level = x; } catch (e) { /* 用默认 */ }
  const THEME = 'dream-mailbox-theme';
  let theme = ''; // 主题图卡，空着就是不限
  try { const x = localStorage.getItem(THEME); if (D.isTheme(x)) theme = x; } catch (e) { /* 用默认 */ }
  const BALLOT = 'dream-mailbox-ballot';
  let ballot = 'table'; // 三人、四人局怎么投票：table 手机放桌上一起指，pass 轮流传着投
  try { if (localStorage.getItem(BALLOT) === 'pass') ballot = 'pass'; } catch (e) { /* 用默认 */ }
  const atTable = () => crowd() && game.phase === 'vote' && ballot === 'table';
  const HUES = 'dream-mailbox-hues';
  let hues = false; // 图角写出主要颜色，给分不清颜色的人
  try { hues = localStorage.getItem(HUES) === '1'; } catch (e) { /* 用默认 */ }
  const hueOf = (id) => D.cardById[id].tags.hue.map((x) => x + '色');
  const hueTag = (id) => (hues ? `<span class="hue" aria-hidden="true">${D.cardById[id].tags.hue.join(' ')}</span>` : ''), altOf = (id) => D.cardById[id].alt + (hues ? `，主要是${hueOf(id).join('和')}` : '');
  let canSave = true, toastTimer = 0;
  function toast(t) { $('toast').textContent = t; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 5000); }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(game)); canSave = true; }
    catch (e) { if (canSave) toast('浏览器不让保存，本局无法续玩'); canSave = false; }
  }
  function load() {
    try {
      const s = localStorage.getItem(KEY); localStorage.setItem(KEY + '-test', '1'); localStorage.removeItem(KEY + '-test');
      const g = s && X.restore(JSON.parse(s));
      if (s && !g) localStorage.removeItem(KEY);
      return g || null;
    } catch (e) { canSave = false; return null; }
  }

  /* 剪贴簿：盖过“最妙”章的图和句，跨局保留，只存在本机。坏条目直接略过。 */
  const ALBUM = 'dream-mailbox-album', ALBUM_MAX = 60;
  function album() {
    try {
      return JSON.parse(localStorage.getItem(ALBUM)).filter((x) => x && D.cardById[x.card] && D.lineOf(x.line)).slice(0, ALBUM_MAX)
        .map((x) => ({ card: x.card, line: x.line, day: /^\d{4}-\d\d-\d\d$/.test(x.day) ? x.day : '' }));
    } catch (e) { return []; }
  }
  const today = () => { const d = new Date(), two = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
  function putAlbum(l) { try { localStorage.setItem(ALBUM, JSON.stringify(l.slice(0, ALBUM_MAX))); } catch (e) { /* 存不进去就只在本局回看 */ } }
  const clip = (h) => { if (h.gem !== undefined) keep(h.options[h.gem].card, h.line); };
  function keep(card, line) { // 新的排前面，同图同句只留一张
    const x = { card, line, day: today() };
    putAlbum([x].concat(album().filter((o) => o.card !== x.card || o.line !== x.line)));
  }

  /* 书架：写完的同图异梦整本留着，只存在本机。 */
  const SHELF = 'dream-mailbox-shelf';
  const shelf = () => { try { return D.write.readShelf(JSON.parse(localStorage.getItem(SHELF))); } catch (e) { return []; } };
  function putShelf(l) { try { localStorage.setItem(SHELF, JSON.stringify(l)); return true; } catch (e) { return false; } }

  /* 默契簿：填过称呼的人跨局对上几次，只存在本机。 */
  const BONDS = 'dream-mailbox-bonds', B = D.bonds;
  const bondBook = () => { try { return B.read(JSON.parse(localStorage.getItem(BONDS))); } catch (e) { return []; } };
  function putBonds(l) { try { localStorage.setItem(BONDS, JSON.stringify(l)); } catch (e) { /* 存不进去就不跨局累计 */ } }

  const stamp = (id, alt) => `<span class="stamp">${D.drawCard(id, alt)}</span>`;

  const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`), text = (id) => esc(D.lineOf(id).text); // 自写句可能含特殊字符
  // 按标点分组，换行只发生在逗号之后
  const phrase = (id) => text(id).match(/[^，]*，|[^，]+/g).map((x) => `<span class="ph">${x}</span>`).join('');

  function send(type, extra) {
    if (daily) { daily.no = type === 'draft' ? extra.no : -1; return true; } // 每日一梦不走牌局，只记正在看的那张
    const r = X.act(game, Object.assign({ type, seat: me === null ? 0 : me, gameId: game.gameId, seq: game.seq }, extra));
    game = r.state;
    if (r.ok) save();
    return r.ok;
  }
  // 机器依次暗选，直到只差人的选择。人是出题者时，先让人看清四张图再揭票。
  /* 每周梦境：同一周大家同一副牌，走正常的单人局，只记第一次玩完的成绩。 */
  const WEEKLY = 'dream-mailbox-weekly', K = D.weekly;
  let weekMem = []; // 存不进去时靠内存
  const weeks = () => { try { const l = K.read(JSON.parse(localStorage.getItem(WEEKLY))); return l.length ? l : weekMem; } catch (e) { return weekMem; } };
  function putWeeks(l) { weekMem = l; try { localStorage.setItem(WEEKLY, JSON.stringify(l)); } catch (e) { /* 关掉页面就没了 */ } }
  const weekName = (x) => `第 ${K.numberOf(x.week)} 周，${D.THEMES[x.theme].name}`;
  function weekHint() { // 首页入口上的一句话
    const w = K.of(today()), x = K.find(weeks(), w.week);
    return x ? `得了 ${x.score} 分` : paused && paused.week === w.week && paused.phase !== 'over' ? `玩到第 ${paused.round} 轮` : `本周${D.THEMES[w.theme].name}`;
  }
  const weekTally = (x) => `<dl class="tally"><div><dt>这一周</dt><dd>${x.score} 分</dd></div><div><dt>连着玩</dt><dd>${K.streak(weeks(), x.week)} 周</dd></div><div><dt>最好一周</dt><dd>${K.best(weeks())} 分</dd></div></dl>`;
  const weekShare = (x) => `梦境投稿箱 每周梦境 ${weekName(x)}\n我得了 ${x.score} 分，第 ${x.place} 名\n四轮：${x.gains.map((n) => '+' + n).join(' ')}\n${location.origin}${location.pathname}`;
  // 终局多出的一段
  function weekHtml() {
    const x = K.find(weeks(), game.week); if (!x) return '';
    return `<h2>每周梦境 ${weekName(x)}</h2>${weekTally(x)}<p class="note">${x.id === game.gameId ? '这一周，大家拿到的牌都一样。发给朋友，比比谁更会寄梦。' : '这一周的成绩已经记过，只算第一次玩完的那局。'}</p><button class="link" data-act="wk-share" data-n="${x.week}">分享这一周的成绩</button>`;
  }
  async function shareText(t) {
    if (navigator.share) { try { await navigator.share({ text: t }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(t); toast('成绩已复制，粘贴给朋友吧'); } catch (e) { sheet('复制这段发给朋友', `<p class="copy">${esc(t).replace(/\n/g, '<br>')}</p>`, '<button class="btn main" data-act="menu-close">关闭</button>'); }
  }
  function runAI(openVotes) {
    for (;;) {
      if (game.phase === 'vote' && !openVotes && !seats().some((s, i) => s.kind === 'human' && i !== game.speaker)) return;
      const seat = X.pending(game).find((i) => !isHuman(i));
      if (seat === undefined) return;
      game = D.ai.step(game, seat);
    }
  }
  function randomSeed() {
    const a = new Uint32Array(1);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(a); else a[0] = Date.now();
    return a[0];
  }
  // 单人局第三席由种子决定是小潮还是阿远，同一个种子总是同一位
  function start(seed, mode, names, n, pair, lv, pack, guest = seed % 2 === 0) {
    game = X.newGame(seed, 'g' + randomSeed().toString(36), mode, names, n, pair, lv, pack, guest); paused = null;
    me = party() ? null : 0;
    if (!canSave) toast('浏览器不让保存，本局无法续玩');
    advance();
  }
  // 一次确认之后：机器行动、存档，再决定下一屏给谁看
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  function advance(openVotes, fresh) { // fresh：刚投完票，揭晓要分步演
    runAI(openVotes); save(); if (game.phase === 'over' && party()) putBonds(B.log(bondBook(), game, today())); if (game.phase === 'over' && game.week) putWeeks(K.log(weeks(), game)); guard(); clearTimeout(actTimer);
    act = fresh && game.phase === 'reveal' && !still.matches ? 0 : null; if (act === 0) shownAt = -999;
    if (party() && turn() !== me) unload();
    render(true);
    if (act === 0) { wait(0); D.sound.play('votes', game.votes.map((x, i) => (x === null ? -1 : Number(lag(i)))).filter((x) => x >= 0)); } else if (fresh && game.phase === 'reveal') chime();
  }
  // 先卸掉所有私密内容，再画交接页或公开页
  function unload() {
    me = null; preview.dataset.stage = '';
    for (const d of [confirmBox, preview, menuBox]) if (d.open) d.close();
    for (const id of ['pv-art', 'pv-lines', 'pv-strip', 'cf-art', 'cf-line', 'pv-title', 'cf-title']) $(id).textContent = '';
  }
  function cover() { unload(); guard(); render(true); }

  const COPY = {
    compose: { pick: () => '投这一组', title: '寄出这一组吗？', note: '寄出后不能更改。其他人只会看到这句话，看不到图是哪张。', ok: '确认寄出' },
    submit: { pick: () => '确认交这张' }, vote: { pick: (i) => `确认投给 ${i + 1} 号` } // 点图只是拟选，再点这一下才算数，不另弹确认层
  };
  const OUTCOME = {
    some: (h) => `三人里有 ${h.hits} 人猜中`, all: () => '三人全猜中了', none: () => '没有人猜中'
  };
  const seatName = (i) => `${seats()[i].mark} ${seats()[i].name}`;
  const hueBtn = () => `<button class="link" data-act="hues" aria-pressed="${hues}">颜色名${hues ? '开' : '关'}</button>`;
  const soundBtn = () => `<button class="link" data-act="sound">声音${D.sound.on() ? '开' : '关'}</button>`;
  // 合作局：两人合计对两台机器合计
  const pair = () => seats().filter((s) => s.kind === 'human').map((s) => s.name).join('和');
  const tally = (scores) => X.sides(scores).join(' 比 ');
  const TEAM_RULE = '两人的分加在一起，和阿灯、石头的合计比。出题要让队友懂，又别让机器全懂。';
  // 这一轮配合得怎样。只说揭晓后已经公开的事
  function teamwork(h) {
    const n = (i) => seats()[i].name, right = (i) => h.votes[i] !== null && h.options[h.votes[i]].author === h.speaker, bots = [1, 3].filter(right).length;
    if (h.speaker % 2 === 0) {
      const o = 2 - h.speaker;
      return right(o) ? [`只有${n(o)}看懂了，两台机器都猜错。这就是默契。`, `${n(o)}看懂了，机器只懂了一台。正好。`, `${n(o)}看懂了，可机器也全看懂了。下次说得再绕一点。`][bots]
        : bots ? `机器看懂了，${n(o)}却没看懂。问问哪里想岔了。` : `${n(o)}没看懂，机器也没看懂。这句藏得太深。`;
    }
    const lured = [[0, 2], [2, 0]].find(([a, b]) => h.options[h.votes[b]].author === a);
    if (lured) return `${n(lured[1])}被${n(lured[0])}的图骗走了，自己人骗了自己人。`;
    return [`两位都没猜中${n(h.speaker)}的图。`, `${right(0) ? n(0) : n(2)}猜中了，${right(0) ? n(2) : n(0)}没猜中。`, '两位都猜中了。'][[0, 2].filter(right).length];
  }
  const teamHtml = (h) => (game.team ? `<div class="team"><p class="sum"><span>${pair()}</span><b>${X.sides(h.scores)[0]}</b><i>比</i><b>${X.sides(h.scores)[1]}</b><span>阿灯和石头</span></p><p class="team-say">${teamwork(h)}</p></div>` : '');
  // 计分亮出来时的一声：手里有真人得了 3 分以上就响得高兴些
  const chime = () => { const r = game.history[game.round - 1].rows; D.sound.play(r.some((x, i) => isHuman(i) && x.total >= 3) ? 'good' : 'plain'); };
  const MENU = '<button class="btn ghost menu" data-act="menu">菜单</button>';
  // 当前能翻看的图：手牌，或混洗后的四张
  const pool = (v) => (v.options && v.phase !== 'compose' ? v.options.map((o) => o.card) : v.hand);
  // 图卡右下角的放大镜。交图和投票时点图就是拟选，想细看点这里；看大图不会改掉已经选好的那张
  const zoomBtn = (i, name) => `<button class="zoom" data-act="open" data-i="${i}" aria-label="看${name}大图"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5.5 5.5M10.5 8v5M8 10.5h5"/></svg></button>`;
  const chosen = (v) => (!v.draft ? -1 : v.phase === 'vote' ? v.draft.no : v.hand.indexOf(v.draft.card));

  function render(moved) {
    if (away) renderAway();
    else if (lesson) renderLesson();
    else if (daily) renderDaily();
    else if (book) renderBook();
    else if (!game) renderHome();
    else if (covered()) renderCover();
    else if (atTable()) renderTable();
    else { const v = view(); ({ compose: renderPick, submit: renderPick, vote: renderPick, reveal: renderReveal, over: renderOver })[v.phase](v, moved); }
    if (moved) { window.scrollTo(0, 0); const h = app.querySelector('h1'); h.tabIndex = -1; h.focus({ preventScroll: true }); }
  }
  const tastes = () => seats().map((s, i) => (s.kind === 'ai' ? `${s.name}${X.levelOf(game) === 'easy' ? '只看' : '看重'}${D.ai.favorite(i, game.guest)}` : '')).filter(Boolean).join('，');
  const levelNote = () => !bots() ? '这一局没有机器，四位都是真人。' : `机器是${LEVEL_NAME[X.levelOf(game)]}。${tastes()}。${X.levelOf(game) === 'hard' ? `出题不露偏好，它们别的也会顾到。${game.guest ? '阿远出题藏得深一点，要多想一步。' : ''}机器出的题，贴得过分的图不投；只说一个词的句子，就投这个词最显眼的图。` : '出题也多半从这里想起。'}${X.levelOf(game) === 'easy' ? '' : '寓意和颜色它们也会想到一点，比如离别、陪伴，或者哪张图最红。'}`;
  const list = (tags) => `「${tags.join('、')}」`;
  // 一次错投的原因，与机器投票用的是同一套算式
  function whyWrong(m) {
    const n = `${m.no + 1} 号`, kind = m.kind && D.ai.NAME[m.kind];
    if (m.why === 'guess') return m.shared.length ? `也许是因为 ${n}里也有${list(m.shared)}。` : crowd() ? '' : `游戏没看出 ${n}和这句话有什么关系，听听本人怎么说。`; // 真人的心思只能推测
    if (m.why === 'old') return '这一票是题库更新前投的，当时的理由没有留下来。';
    if (m.why === 'wary') return '答案太贴题了。老手觉得机器出题不会说得这么白，起了疑心，没敢投。';
    if (m.why === 'focus') return `句子里只读得出「${m.word}」。老手挑了它最显眼的一张，也就是 ${n}。`;
    if (m.why === 'blank') return m.only ? `只看${D.ai.NAME[m.only]}，哪张都对不上，随手投的。` : '哪张都对不上这句话，随手投的。';
    if (m.why === 'tie') return `${m.only ? `只看${D.ai.NAME[m.only]}，` : ''}${n}和答案一样贴题，随手选了一张。`;
    if (m.why === 'kin') return `${n}和答案同样贴题，但句子里的「${m.kin[0]}」让人想到 ${n}里的「${m.kin[1]}」。`;
    if (m.kind !== m.fav) return `先看${D.ai.NAME[m.fav]}，${m.lead > 0 ? `${n}略占上风` : m.lead < 0 ? '答案略占上风' : '两张不分上下'}；再比${kind}，${whyWrong({ ...m, fav: m.kind }).replace(`${kind}上，`, '')}`;
    if (m.why === 'more') return `${kind}上，${n}对上了${list(m.shared)}，答案${m.other.length ? `只对上${list(m.other)}` : '一个也没对上'}。`;
    return m.shared.join() === m.other.join() ? `${n}和答案都对上了${list(m.shared)}，但 ${n}的其他${kind}更少，显得更贴题。`
      : `${n}对上了${list(m.shared)}，答案对上了${list(m.other)}，但 ${n}的其他${kind}更少，显得更贴题。`;
  }
  const misses = (h) => seats().map((_, i) => D.ai.explain(h, i, game.mode, game.level, game.guest)).filter((m) => m && whyWrong(m));
  function whyAll(h) {
    const m = D.ai.explainAll(h); if (!m || !m.answer.length) return ''; // 自写句可能一个词都没认出来
    return `答案对上了${list(m.answer)}，最像的诱饵 ${m.no + 1} 号${m.decoy.length ? `${m.decoy.length < m.answer.length ? '只' : '也'}对上${list(m.decoy)}` : '一个也没对上'}。`;
  }
  // 机器出题时从哪儿想起。说出来，玩几轮就能摸清每台机器的脾气
  function voiceSay(h) { const x = D.ai.voice(h, game.mode, game.level, game.guest); return x ? `${seats()[x.seat].name}出题先想${D.ai.NAME[x.kind]}，这次想到的是${list(x.tags)}。` : ''; }
  function rarity(h) {
    const a = h.options.find((o) => o.author === h.speaker);
    const l = D.lineOf(h.line); if (!bots() && !l.cards) return ''; // 没有机器时，不拿标签评真人写的句子
    const known = D.tagsOf(l), p = D.ai.percentile(a.card, h.line);
    const read = l.cards ? '' : known.length ? `机器从这句话里认出了${list(known)}。` : '机器没认出这句话里的词，全凭乱猜。';
    if (!known.length) return read;
    if (!l.cards && !X.touches(a.card, l).length) return `${read}可答案图里没有这些，机器只能随手投。这是机器认的词太少，不是话没说好。`;
    return read + (l.cards ? '' : '只按这些词看：') + (p >= 0.95 ? '这句话说得直白，熟悉这张图的人一眼就能对上。' : p >= 0.75 ? '这句话和图对得上，也给别的图留了余地。' : p >= 0.5 ? '这句话绕了个弯，要多想一步。' : '图上能直接对上的不多，要靠联想。');
  }
  const RULES = '<ol><li>出题人给自己的图配一句话，其他人各交一张也像这句话的图。</li><li>四张混在一起，猜哪张是出题人的。</li><li>有人猜中、有人没猜中：出题人和猜中的人各得 3 分。</li><li>全猜中或全没猜中：出题人 0 分，其他人各得 2 分。</li><li>你的图骗到别人一票，再加 1 分。出题人不算。</li></ol>';
  /* 教学：亲手猜一次、出一次题。图、票和结果都是排好的，计分走真正的裁判。 */
  const LEARNED = 'dream-mailbox-learned'; let lesson = null, learned = false;
  try { learned = localStorage.getItem(LEARNED) === '1'; } catch (e) { /* 当作没学过 */ }
  const LESSON = {
    line: 's03', cards: [['c04', 2], ['c41', 0], ['c01', 1], ['c37', 3]], // 图和作者；小潮（席位 2）出题
    card: 'c08', says: [['all', '有人顺着长梯，爬向云上的门', '三人全猜中了，你得 0 分。', '说得太白，谁都不会认错。'], ['some', '再往上走，就到了小时候', '有人猜中，有人没猜中，你得 3 分。', '有人懂，有人被别的图带偏，正好。'], ['none', '星期二下午三点', '没有人猜中，你得 0 分。', '只有自己懂，等于没说。']]
  };
  const lessonView = () => ({ phase: 'vote', options: LESSON.cards.map(([card, who]) => ({ card, mine: who === 0 })), hand: [], draft: null, canAct: false, publicLine: LESSON.line, history: [], speaker: 2, seat: 0 }); // 只给放大镜看大图用
  function renderLesson() {
    const L = lesson, seat = (i) => X.SEATS[i], out = '<button class="btn ghost menu" data-act="ls-out">退出</button>';
    if (L.step === 'write') {
      const got = LESSON.says.find((x) => x[0] === L.say);
      app.innerHTML = `<section class="screen lesson write"><div class="ask"><h1>换你出题，选一句配这张图</h1><p class="tip">三句都可以点开试试，看看会怎样。</p></div>
        <div class="hand n1"><div class="card">${stamp(LESSON.card)}</div></div>
        <div class="says">${LESSON.says.map(([k, t]) => `<button class="slip" data-act="ls-say" data-k="${k}" aria-pressed="${k === L.say}"><i aria-hidden="true">✓</i><span>${t}</span></button>`).join('')}
        <p class="verdict" role="status">${got ? `<b>${got[2]}</b>${got[3]}` : '出题不是越难越好，要让一部分人猜中。'}</p></div>
        <div class="bar">${out}<button class="btn main" data-act="ls-play" data-mode="solo" ${L.say === 'some' ? '' : 'disabled'}>${L.say === 'some' ? '学会了，开一局' : '试到得 3 分为止'}</button></div></section>`;
      return;
    }
    const open = L.step === 'score', to = [open ? LESSON.cards[L.no][1] : null, 2, null, 0], res = open && X.score(2, to);
    const cards = LESSON.cards.map(([id, who], i) => {
      const mine = who === 0, on = open ? who === 2 : i === L.no, by = open ? [0, 1, 3].filter((x) => to[x] === who) : [];
      const inner = `${stamp(id, false)}${hueTag(id)}<span class="no">${i + 1}</span>${by.length ? `<span class="votes">${by.map((x) => `<i class="s${x}">${seat(x).mark}</i>`).join('')}</span>` : ''}${open ? `<span class="tag${on ? '' : ' own'}">${on ? '✓ 答案 ' : ''}<span class="who">${seat(who).mark} ${seat(who).name}</span></span>` : mine ? '<span class="tag own">你的图</span>' : on ? '<span class="tag">✓ 拟选</span>' : ''}`;
      const label = `${i + 1} 号：${altOf(id)}${open ? `，${seat(who).name}的图，得票：${by.map((x) => seat(x).name).join('、') || '无'}` : mine ? '，你交的图' : on ? '，已拟选' : ''}`;
      return open ? `<div class="card${on ? ' picked' : ''}" role="img" aria-label="${label}">${inner}</div>` : `<div class="cell"><button class="card${on ? ' picked' : ''}" data-act="ls-card" data-i="${i}" aria-label="${label}"${mine ? ' disabled' : ''}>${inner}</button>${zoomBtn(i, `${i + 1} 号`)}</div>`;
    }).join('');
    const row = (i) => { const r = res.rows[i], fool = [0, 1, 3].filter((x) => to[x] === i).map((x) => seat(x).name).join('、'); return `<li><b class="s${i}">${seat(i).name} +${r.total}</b>${i === 2 ? '有人猜中，也有人没猜中，得 3 分。' : `${r.hit ? '猜中得 3 分' : '没猜中得 0 分'}${r.lure ? `，图骗到${fool}再加 ${r.lure} 分` : ''}。`}</li>`; };
    app.innerHTML = !open ? `<section class="screen pick lesson"><div class="ask"><h1 class="q">「${phrase(LESSON.line)}」</h1><p class="tip">这是小潮写的。哪张是小潮的图？</p></div>
      <div class="hand n4">${cards}</div>
      <div class="draft"><p class="note">另外三张是你、阿灯和石头交的，都想骗票。点图选中，点放大镜细看。</p></div>
      <div class="bar">${out}<button class="btn main" data-act="ls-vote" ${L.no < 0 ? 'disabled' : ''}>${L.no < 0 ? '先点一张图' : `投给 ${L.no + 1} 号`}</button></div></section>`
      : `<section class="screen reveal lesson"><div class="ask"><h1>${L.no ? '没猜中，答案是 1 号' : '猜中了，就是 1 号'}</h1><p class="q">「${phrase(LESSON.line)}」</p></div>
      <div class="hand wide">${cards}</div>
      <div class="side"><h2>这一轮的分</h2><ul class="why">${[0, 1, 2, 3].map(row).join('')}</ul></div>
      <div class="bar stick">${out}<button class="btn main" data-act="ls-write">换我出题</button></div></section>`;
  }
  /* 每日一梦：借用牌局的大图和投票界面，view() 在这里换成当天的一封信。猜一封存一封，刷新不能重猜。 */
  const DAILY = 'dream-mailbox-daily'; let daily = null, dailyMem = null; // daily：{ d 题目, r 记录, at 第几封, no 拟选, open 已揭晓 }
  function dailyRecord(d) {
    let raw = null; try { raw = JSON.parse(localStorage.getItem(DAILY)); } catch (e) { /* 当作没玩过 */ }
    const r = D.daily.record(raw, d), m = D.daily.record(dailyMem, d); return m.picks.length > r.picks.length ? m : r; // 存不进去时靠内存
  }
  const letterNow = () => daily.d.letters[daily.at];
  const dailyView = () => { const x = letterNow(); return { phase: 'vote', options: x.options.map((card) => ({ card, mine: false })), hand: [], draft: daily.no < 0 ? null : { no: daily.no }, canAct: !daily.open, publicLine: x.line, history: [], speaker: x.from, seat: 0 }; };
  const dailyName = (x) => X.seatsOf('solo', undefined, x.guest)[x.from].name;
  function dailyWhy(x, pick) {
    const w = D.daily.reason(x, pick), n = `${pick + 1} 号`, kind = D.ai.NAME[w.kind], head = `${dailyName(x)}看重${kind}。答案对上了${list(w.answer)}，`;
    return pick === x.answer ? `${head}另外三张都没这么贴。` : `${head}${n}${w.picked.length ? `只对上${list(w.picked)}` : '一个也没对上'}。${w.also ? `不过这句话配 ${n}也说得通，你没想错，只是${dailyName(x)}想的不是那张。` : w.other.length ? `${n}里也有${list(w.other)}，难怪会选它，只是${dailyName(x)}没先看这个。` : ''}`;
  }
  const dailyShare = () => `梦境投稿箱 每日一梦 第 ${daily.d.no} 期\n${D.daily.hits(daily.d, daily.r).map((x) => (x ? '✉️' : '⬜')).join('')} 三封信猜中 ${D.daily.hits(daily.d, daily.r).filter(Boolean).length} 封\n${location.origin}${location.pathname}`;
  function renderDaily() {
    const { d, r, at } = daily, out = (t) => `<button class="btn ghost${t ? '' : ' menu'}" data-act="dl-out">${t || '退出'}</button>`, no = d.no > 0 ? `每日一梦第 ${d.no} 期` : '每日一梦';
    if (at >= 3) {
      const ok = D.daily.hits(d, r), n = ok.filter(Boolean).length, run = D.daily.streak(d, r);
      app.innerHTML = `<section class="screen over daily"><div class="ask"><h1>${n === 3 ? '三封全猜中了' : n ? `今天猜中 ${n} 封` : '今天一封也没猜中'}</h1><p class="note">${no}，${d.day.replace(/-/g, '.')}</p></div>
        <dl class="tally"><div><dt>连续</dt><dd>${run} 天</dd></div><div><dt>一共猜过</dt><dd>${r.days} 天</dd></div><div><dt>一共猜中</dt><dd>${r.right} 封</dd></div></dl>
        <ul class="gem-list">${d.letters.map((x, i) => `<li>${stamp(x.options[x.answer])}<span><small>${dailyName(x)}寄的，${ok[i] ? '✓ 猜中' : '✗ 没猜中'}</small><b>「${text(x.line)}」</b><span class="ops">${posterBtn({ card: x.options[x.answer], line: x.line, day: d.day })}</span></span></li>`).join('')}</ul>
        <p class="note">同一天，大家收到的是同样三封信。把成绩发给朋友，看看谁更懂它们。明天换新的。</p>
        <div class="bar stick">${out('回首页')}<button class="btn main" data-act="dl-share">分享成绩</button></div></section>`;
      return;
    }
    const x = letterNow(), name = dailyName(x), kind = D.ai.NAME[x.kind], pick = daily.no, open = daily.open, right = pick === x.answer;
    const cards = x.options.map((id, i) => {
      const win = open && i === x.answer, on = open ? win : i === pick, mark = open ? (win ? '✓ 答案' : i === pick ? '你猜的' : '') : on ? '✓ 拟选' : '';
      const card = `<button class="card${on ? ' picked' : ''}" data-act="pick" data-i="${i}" aria-label="${i + 1} 号：${altOf(id)}${mark ? '，' + mark.replace('✓ ', '') : ''}">${stamp(id, false)}${hueTag(id)}<span class="no">${i + 1}</span>${mark ? `<span class="tag${win || !open ? '' : ' own'}">${mark}</span>` : ''}</button>`;
      return open ? card : `<div class="cell">${card}${zoomBtn(i, `${i + 1} 号`)}</div>`;
    }).join('');
    app.innerHTML = !open ? `<section class="screen pick daily"><div class="ask"><h1 class="q">「${phrase(x.line)}」</h1><p class="tip">${name}看重${kind}。哪张是${name}寄的？</p><p class="note">${no}，第 ${at + 1} 封，共 3 封，${['说得直白', '讲的是心情', '藏得最深'][at]}</p></div>
      <div class="hand n4">${cards}</div>
      <div class="draft" aria-live="polite">${pick < 0 ? `<p class="note">${{ obj: '先找句子里提到的东西。', act: '先想句子里的人在做什么。', mood: '先想这句话是什么心情。', idea: '几张都说得通，想想这句话背后在说什么。' }[x.kind]}猜过不能改。</p>` : `<p class="q">猜 ${pick + 1} 号</p><button class="link" data-act="clear" aria-label="取消拟选">取消</button>`}</div>
      <div class="bar">${out()}<button class="btn main" data-act="ask" ${pick < 0 ? 'disabled' : ''}>${pick < 0 ? '先点一张图' : COPY.vote.pick(pick)}</button></div></section>`
      : `<section class="screen reveal daily"><div class="ask"><h1>${right ? `猜中了，就是 ${pick + 1} 号` : `没猜中，答案是 ${x.answer + 1} 号`}</h1><p class="q">「${phrase(x.line)}」</p></div>
      <div class="hand wide">${cards}</div>
      <div class="side"><h2>${name}怎么想的</h2><p class="why-all">${dailyWhy(x, pick)}</p></div>
      <div class="bar stick">${out()}<button class="btn main" data-act="dl-next">${at < 2 ? '拆下一封' : '看今天的成绩'}</button></div></section>`;
  }
  function dailyHint() { // 首页入口上的一句话
    const d = D.daily.of(today()), r = dailyRecord(d), n = r.picks.length;
    return n > 2 ? `今天猜中 ${D.daily.hits(d, r).filter(Boolean).length} 封` : n ? `还有 ${3 - n} 封没拆` : '猜猜寄的哪张';
  }
  /* 同图异梦：看同一张图各写一句，写完一起亮出来。不走牌局，规则在 write.js。写的时候要遮屏，亮出来以后大家一起看。 */
  const W = D.write, BOOK = 'dream-mailbox-write', WRITERS = 'dream-mailbox-writers';
  let book = null, held = false, bookMem = null, writers = 'solo'; // held：该写的那位已经接过手机；bookMem：存不进去时靠内存
  try { const x = localStorage.getItem(WRITERS); if (X.isMode(x)) writers = x; } catch (e) { /* 用默认 */ }
  function bookLoad() { let raw = null; try { raw = JSON.parse(localStorage.getItem(BOOK)); } catch (e) { /* 当作没有 */ } const b = W.restore(raw || bookMem); return b && b.phase !== 'over' ? b : null; }
  function bookSave() { bookMem = book; try { localStorage.setItem(BOOK, JSON.stringify(book)); } catch (e) { if (canSave) toast('浏览器不让保存，关掉页面就没了'); canSave = false; } }
  function bookDrop() { bookMem = null; try { localStorage.removeItem(BOOK); } catch (e) { /* 本来就没存上 */ } }
  function bookSend(type, extra) { const r = W.act(book, Object.assign({ type, seq: book.seq }, extra)); book = r.book; if (r.ok) bookSave(); return r.ok; }
  const bookPage = () => Math.min(book.pages.length + (book.phase === 'write' || book.phase === 'guess' ? 1 : 0), W.PAGES);
  const writeHint = () => { const b = bookLoad(); return b ? `写到第 ${b.pages.length + (b.phase === 'open' ? 0 : 1)} 张` : '看图各写一句'; };
  function writeSetup(list) {
    const n = X.PEOPLE[writers];
    return `<div class="length four" role="group" aria-label="几个人写">${[['solo', '一人'], ['duo', '两人'], ['trio', '三人'], ['quad', '四人']].map(([k, t]) => `<button data-act="wr-people" data-n="${k}" aria-pressed="${k === writers}"><b>${t}</b></button>`).join('')}</div>
      ${n > 1 ? `<div class="names">${(list || names(n)).map((x, i) => `<label><span>第${'一二三四'[i]}位</span><input id="name-${i}" type="text" maxlength="4" autocomplete="off" value="${x}"></label>`).join('')}</div>` : ''}
      <p>${['阿灯、小潮和石头也各挑一句，看看你们想的一不一样。', '阿灯和石头也各挑一句，混在里面。', '阿灯也挑一句，混在里面。', '四位各写一句。'][n - 1]}</p>`;
  }
  // 一本里的三页，刚写完和从书架翻开都这么排。shelfAt：书架上第几本，刚写完的没有
  const leaves = (b, shelfAt) => { const S = W.seatsOf(b); return b.pages.map((p, k) => `<article class="leaf">${stamp(p.card)}<div><ul>${p.order.map((i) => `<li${p.gem === i ? ' class="gem"' : ''}><small class="s${i}">${S[i].mark} ${S[i].name}${p.gem === i ? '，最妙' : ''}</small><b>${text(p.lines[i])}</b></li>`).join('')}</ul><button class="link" data-act="poster" data-page="${k}"${shelfAt === undefined ? '' : ` data-shelf="${shelfAt}"`}>做成图片</button></div></article>`).join(''); };
  const writersOf = (b) => W.seatsOf(b).filter((s) => s.kind === 'human').map((s) => s.name).join('、');
  const shelfLink = () => { const k = shelf().length; return k ? `<button class="link" data-act="shelf">翻看写过的 ${k} 本</button>` : ''; };
  function renderBook() {
    const b = book, S = W.seatsOf(b), n = (i) => S[i].name, many = b.mode !== 'solo', at = `第 ${bookPage()} 张，共 ${W.PAGES} 张`, out = '<button class="btn ghost menu" data-act="wr-out">退出</button>', who = W.next(b);
    const said = (id) => `<span>${phrase(id)}</span>`;
    if (b.phase === 'over') {
      app.innerHTML = `<section class="screen over book"><div class="ask"><h1>同一张图，各有各的梦</h1><p class="note">${shelf().some((x) => x.id === b.id) ? '这一本已经收上书架，从首页的“同图异梦”进去就能翻。' : '这一本没能存下来，想留就做成图片。'}${b.pages.some((p) => p.gem !== undefined) ? '盖过章的另收进剪贴簿。' : ''}</p><button class="link" data-act="poster" data-whole="1">整本做成一张图片</button></div>
        ${leaves(b)}
        <div class="bar stick"><button class="btn ghost" data-act="wr-out">回首页</button><button class="btn main" data-act="wr-again">再写一本</button></div></section>`;
      return;
    }
    if (b.phase === 'write') {
      if (many && !held) { coverPage(who, n(who), `<p class="note">同图异梦，${at}。轮到${n(who)}写，${b.mode === 'duo' ? n(who === 0 ? 2 : 0) : '其他人'}别看屏幕。</p>`, `${out}<button class="btn main" data-act="wr-take">我是${n(who)}，看图</button>`); return; }
      app.innerHTML = `<section class="screen wr"><div class="ask"><h1>${many ? `${n(who)}，给这张图写一句` : '给这张图写一句'}</h1><p class="note">${at}。写得像不像都行，没有分数。</p></div>
        <div class="pic">${stamp(W.cardOf(b))}</div>
        <div class="body"><label class="own"><span>你看到了什么？</span><input id="wr-own" type="text" maxlength="${D.OWN_MAX}" enterkeyhint="done" autocomplete="off" placeholder="最多 ${D.OWN_MAX} 字" value="${esc(b.draft)}"></label>
        <div class="helps"><button class="link" data-act="wr-hint"><span id="wr-hint">${hintNow()}</span> 换个引子</button>${W.fresh(b) ? '<button class="link" data-act="wr-swap">换张图</button>' : ''}</div></div>
        <div class="bar">${out}<button class="btn main" data-act="wr-write"></button></div></section>`;
      wrReady(); return;
    }
    const g = guesses(), open = b.phase === 'open', page = open ? b.pages[b.pages.length - 1] : { card: W.cardOf(b), lines: b.lines, order: b.order }, twins = open ? W.twins(page) : [];
    const bots = S.filter((s) => s.kind === 'ai').map((s) => s.name), taste = S.map((s, i) => (s.kind === 'ai' ? `${s.name}先看${D.ai.favorite(i)}` : '')).filter(Boolean).join('，');
    app.innerHTML = `<section class="screen wr read"><div class="ask"><h1>${open ? (many ? '原来是这样写的' : '原来他们这样看') : '四句都在说这张图'}</h1><p class="note">${open ? '点一句最妙的盖章，收进首页的剪贴簿。' : many ? `先猜猜哪句是谁写的，说出口再揭开。${bots.length ? `有${bots.length > 1 ? '两' : '一'}句是${bots.join('和')}挑的。` : ''}` : `猜猜哪句是谁的，点一下填名字，不猜也行。${taste}。`}</p></div>
      <div class="pic">${stamp(page.card)}</div>
      <div class="body">${page.order.map((i, k) => (open ? `<button class="slip" data-act="wr-gem" data-i="${i}" aria-pressed="${page.gem === i}"><b class="num">${page.gem === i ? '妙' : k + 1}</b>${said(page.lines[i])}<small>${S[i].mark} ${n(i)}${!many && g[i] ? (g[i] === i ? '，猜对' : `，你猜${n(g[i])}`) : ''}</small></button>` : many || i === 0 ? `<p class="slip"><b class="num">${k + 1}</b>${said(page.lines[i])}${many ? '' : '<small>● 你</small>'}</p>` : `<button class="slip" data-act="wr-guess" data-i="${i}"><b class="num">${k + 1}</b>${said(page.lines[i])}<small>${g[i] === null ? '谁写的？' : `猜${n(g[i])}`}</small></button>`)).join('')}
      ${twins.length ? `<p class="talk">${twins.map(n).join('和')}写了一模一样的话！</p>` : open && !many && guessSay(S) ? `<p class="talk">${guessSay(S)}</p>` : open && many ? `<p class="talk">${W.TALKS[(b.seed + b.at) % W.TALKS.length]}</p>` : ''}</div>
      <div class="bar stick">${out}<button class="btn main" data-act="${open ? 'wr-next' : 'wr-open'}">${!open ? '揭开是谁写的' : b.pages.length < W.PAGES ? '下一张图' : '合上，看看这一本'}</button></div></section>`;
  }
  /* 单人时可以猜每句是谁挑的：点一句换一个名字，一个名字只用一次。不计分，只留在这一页，刷新就清掉。 */
  let guess = [null, null, null, null], guessAt = '';
  const guessKey = () => book.id + ':' + book.at;
  function guesses() { if (guessAt !== guessKey()) { guessAt = guessKey(); guess = [null, null, null, null]; } return guess; }
  function guessNext(i) {
    const g = guesses(), free = [1, 2, 3].filter((s) => s === g[i] || !g.includes(s)), at = free.indexOf(g[i]);
    g[i] = at + 1 < free.length ? free[at + 1] : null; // 转完一圈回到空白
  }
  function guessSay(S) {
    const g = guesses(), done = [1, 2, 3].filter((i) => g[i] !== null), hit = done.filter((i) => g[i] === i); if (!done.length) return '';
    return hit.length === 3 ? '三句全认出来了，你已经摸清他们的脾气。' : hit.length ? `认对了${hit.map((i) => S[i].name).join('、')}。` : '一句也没认对。他们有时也会看向同一处。';
  }
  let hint = 0; const hintNow = () => W.HINTS[(book.seed + book.at * 3 + hint) % W.HINTS.length];
  function wrReady() { const b = app.querySelector('[data-act=wr-write]'), ok = !!W.lineFor(book.draft); b.disabled = !ok; b.textContent = ok ? '写好了' : '先写一句'; }
  function renderHome() {
    const on = paused && paused.phase !== 'over' ? paused : null;
    app.innerHTML = `<section class="screen home${on ? ' paused' : ''}">
      <div class="head"><h1>梦境投稿箱</h1><div class="tools${album().length && bondBook().length ? ' all' : ''}">${album().length ? '<button class="link" data-act="album">剪贴簿</button>' : ''}${bondBook().length ? '<button class="link" data-act="bonds">默契簿</button>' : ''}<button class="link" data-act="prefs">设置</button></div><p class="lead">挑一张梦，配一句话，寄给别人猜。</p></div>
      <div class="fan"><button class="entry" data-act="daily">${stamp('c78', false)}<span class="letter"><b>每日一梦</b><span>${dailyHint()}</span></span></button><button class="entry" data-act="write">${stamp('c75', false)}<span class="letter"><b>同图异梦</b><span>${writeHint()}</span></span></button><button class="entry" data-act="weekly">${stamp('c93', false)}<span class="letter"><b>每周梦境</b><span>${weekHint()}</span></span></button></div>
      <div>${RULES}
      <div class="length" role="group" aria-label="一局几轮">${D.ROUND_CHOICES.map((n) => `<button data-act="rounds" data-n="${n}" aria-pressed="${n === rounds}"><b>${n} 轮</b> 每人出题${n === 4 ? '一' : '两'}次</button>`).join('')}</div>
      <div class="length three" role="group" aria-label="机器水平">${X.LEVELS.map((x) => `<button data-act="level" data-n="${x}" aria-pressed="${x === level}"><b>${LEVEL_NAME[x]}</b>机器</button>`).join('')}</div>
      <div class="length pack" role="group" aria-label="主题图卡"><span>图卡</span>${[['', '不限'], ...Object.entries(D.THEMES).map(([k, x]) => [k, x.name])].map(([k, t]) => `<button data-act="theme" data-n="${k}" aria-pressed="${k === theme}"><b>${t}</b></button>`).join('')}</div>${canSave ? '' : '<p class="note"><b class="warn">浏览器不让保存，本局无法续玩。</b></p>'}
      ${on ? `<div class="bar first"><button class="btn main" data-act="resume">继续${on.week ? '每周梦境' : on.team ? '双人合作' : PARTY_NAME[on.mode] || '单人'}${on.week ? '' : '局'}第 ${on.round} 轮</button></div>` : ''}
      <div class="bar"><button class="btn ${on ? 'ghost' : 'main'}" data-act="start" data-mode="solo">单人开局</button><button class="btn ghost" data-act="start" data-mode="${people}">多人同机</button><button class="btn ghost menu${learned ? '' : ' hot'}" data-act="lesson">教学</button></div></div></section>`;
  }
  // 交接页：除了已经公开的那句话，不含任何本轮信息，接手的人点了才渲染手牌
  function renderCover() {
    const i = turn(), s = seats()[i], job = { compose: '出题', submit: '交图', vote: '投票' }[game.phase], other = crowd() ? '其他人' : seats().find((x, k) => x.kind === 'human' && k !== i).name;
    coverPage(i, s.name, `<p class="note">第 ${game.round} 轮，共 ${game.rounds} 轮。${other}先别看屏幕。${game.team ? `你们和机器 ${tally(game.scores)}。` : ''}</p>${stintHtml(i)}${crowd() && game.line ? `<p class="q">「${phrase(game.line)}」</p>` : ''}`, `${MENU}<button class="btn main" data-act="take">我是${s.name}，开始${job}</button>`);
  }
  // 接手的人要做几步，做完给谁，一开始就说清楚
  function stintHtml(i) {
    const JOB = { compose: '出题', submit: '交图', vote: '投票' }, { steps, then } = X.stint(game, i, crowd() && ballot === 'table');
    return `<ol class="stint" aria-label="这次要做的事">${steps.map((x) => `<li>${JOB[x]}</li>`).join('')}<li class="then">${then === null ? '一起看结果' : then === 'table' ? '放到桌上' : `传给${seats()[then].name}`}</li></ol>`;
  }
  /* 一起指：手机放桌上，大家看好了，数三下同时伸手指，再把各人指的点进去。这一屏是公开的，不标谁交了哪张。
     count：3、2、1 是正在数，0 是数完开始记；刷新后只要记过一票就接着记。 */
  let count = null, countTimer = 0, countAt = '';
  const tableKey = () => game.gameId + ':' + game.round, voters = () => X.pending(game).filter(isHuman), pointed = (i) => (game.drafts[i] ? game.drafts[i].no : null);
  const tableView = () => { const v = X.viewFor(game, game.speaker); return Object.assign(v, { canAct: false, draft: null, hand: [], myCard: null, options: v.options.map((o) => ({ card: o.card, mine: false })) }); };
  const counting = () => { if (countAt !== tableKey()) { countAt = tableKey(); count = null; clearTimeout(countTimer); } return count === null && voters().some((i) => pointed(i) !== null) ? 0 : count; };
  function countdown(n) {
    clearTimeout(countTimer); countAt = tableKey(); count = n; D.sound.play(n ? 'seal' : 'send'); render();
    if (n) { const at = countAt; countTimer = setTimeout(() => { if (game && atTable() && tableKey() === at && count === n) countdown(n - 1); }, 800); }
    else { guard(); const h = app.querySelector('h1'); h.tabIndex = -1; h.focus({ preventScroll: true }); }
  }
  function wipePoints() { for (const i of voters()) if (game.drafts[i]) send('clear', { seat: i }); } // 换投票方式时，没确认的选择一律清掉，免得露给别人
  function renderTable() {
    const v = tableView(), c = counting(), name = (i) => seats()[i].name, who = name(v.speaker), W = voters(), next = W.find((i) => pointed(i) === null), rec = c === 0, done = next === undefined, bot = seats().find((s) => s.kind === 'ai' && s !== seats()[v.speaker]);
    const cards = v.options.map((o, i) => {
      const by = W.filter((s) => pointed(s) === i);
      return `<div class="cell"><button class="card${by.length ? ' picked' : ''}" data-act="${rec && !done ? 'tb-pick' : 'open'}" data-i="${i}" aria-label="${i + 1} 号：${altOf(o.card)}${by.length ? `，${by.map(name).join('、')}指的` : ''}">${stamp(o.card, false)}${hueTag(o.card)}<span class="no">${i + 1}</span>${by.length ? `<span class="tag own marks">${by.map((s) => `<i class="s${s}">${seats()[s].mark}</i>`).join('')}</span>` : ''}</button>${zoomBtn(i, `${i + 1} 号`)}</div>`;
    }).join('');
    const say = c ? `<p class="tick" role="status">${c}</p>` : !rec ? `<p class="note">手机放中间，先别出声。${who}别给暗示。${bot ? `${bot.name}已经投好了。` : ''}</p>` : done ? `<p class="q">${W.map((i) => `<span class="ph">${seats()[i].mark} ${name(i)} ${pointed(i) + 1} 号</span>`).join(' ')}</p>` : `<p class="q">${seats()[next].mark} ${name(next)}指了几号？</p>`;
    app.innerHTML = `<section class="screen pick table${Array.from(D.lineOf(v.publicLine).text).length > 12 ? ' long' : ''}">${seatsHtml(v)}
      <div class="ask"><h1 class="q">「${phrase(v.publicLine)}」</h1><p class="tip">${rec ? done ? '记好了，对一下再揭晓' : '手别放下，点各人指的那张' : `哪张是${who}的图？${isHuman(v.speaker) ? '另外' : ''}${W.length > 2 ? '三' : '两'}位一起指`}</p><p class="note">第 ${v.round} 轮，共 ${v.rounds} 轮</p></div>
      <div class="hand n4">${cards}</div>
      <div class="draft" aria-live="polite">${say}${rec && next !== W[0] ? '<button class="link" data-act="tb-redo">重记</button>' : ''}</div>
      <div class="bar">${MENU}${rec ? `<button class="btn main" data-act="tb-open" ${done ? '' : 'disabled'}>${done ? '揭晓投票' : `还差 ${W.filter((i) => pointed(i) === null).length} 位`}</button>` : `<button class="btn main" data-act="tb-count" ${c ? 'disabled' : ''}>${c ? '准备伸手' : '都想好了，数三下'}</button>`}</div></section>`;
  }
  function coverPage(i, name, note, bar) {
    app.innerHTML = `<section class="screen cover"><div class="ask"><h1>请把手机交给${name}</h1>${note}</div>
      <div class="env s${i}" aria-hidden="true"><svg viewBox="0 0 300 200"><rect width="300" height="200" rx="6" fill="#fbf3df"/><path d="M0 194L112 96M300 194L188 96" stroke="#d9c79a" stroke-width="3"/><path d="M2 4L150 120L298 4Z" fill="#efe2c2" stroke="#d9c79a" stroke-width="3" stroke-linejoin="round"/><circle cx="150" cy="112" r="32" fill="#c8402f"/><circle cx="150" cy="112" r="25" fill="none" stroke="#e0705c" stroke-width="2"/></svg><b class="n${Array.from(name).length}">${name}</b></div>
      <div class="bar">${bar}</div></section>`;
  }
  // 另一个标签页接着玩了：这里停手，免得两边互相覆盖存档
  function renderAway() {
    app.innerHTML = `<section class="screen cover"><div class="ask"><h1>这局正在另一个标签页里玩</h1><p class="note">为免进度互相覆盖，这一页先停下。</p></div>
      <div class="bar" style="margin-top:auto"><button class="btn main" data-act="reclaim">在这里继续</button></div></section>`;
  }
  function seatsHtml(v) {
    const state = (i) => {
      if (v.phase === 'reveal' && act === null) return `<strong>+${v.history[v.round - 1].rows[i].total}</strong>`;
      if (i === v.speaker) return '出题';
      if (v.phase === 'compose') return '等待';
      if (v.phase === 'reveal') return '已投';
      const w = v.waiting.includes(i);
      return v.phase === 'submit' ? (w ? '未交' : '已交') : w ? '未投' : '已投';
    };
    return `<ul class="seats" aria-label="座位与总分">${seats().map((s, i) => `<li class="s${i}${i === v.speaker ? ' on' : ''}${party() && v.canAct && i === v.seat ? ' me' : ''}"><b><i aria-hidden="true">${s.mark}</i> ${s.name}</b><span>${v.scores[i] - (v.phase === 'reveal' && act !== null ? v.history[v.round - 1].rows[i].total : 0)} 分 ${state(i)}</span></li>`).join('')}</ul>`;
  }

  /* 出题、交图、投票共用一屏：上方提示，中间图卡，底部二次确认 */
  function renderPick(v) {
    const cards = pool(v), on = chosen(v), voting = v.phase === 'vote', who = seats()[v.speaker].name;
    const round = `第 ${v.round} 轮，共 ${v.rounds} 轮${game.team ? `，你们和机器 ${tally(v.scores)}` : ''}`;
    const duo = party(), self = seats()[v.seat].name; // 多人局直接点名，免得忘了手机在谁手里
    const head = v.phase === 'compose'
      ? `<h1>${duo ? `${who}来出题` : '轮到你出题'}，挑一张图</h1><p class="note">${round}。点开挑句子，翻看不耗牌。</p>`
      : `<h1 class="q">「${phrase(v.publicLine)}」</h1><p class="tip">${!voting ? duo ? `${self}，交一张最像这句话的图` : `${who}出的题。交一张最像这句话的图` : v.canAct ? `${duo ? `${self}，` : ''}哪张是${who}的图？` : '四张图已混洗，你出题，本轮不投票'}</p><p class="note">${round}</p>`;
    const label = (id, i) => `${voting ? `${i + 1} 号` : `第 ${i + 1} 张`}：${altOf(id)}${voting && v.options[i].mine ? '，你交的图' : ''}${i === on ? '，已拟选' : ''}`;
    const tag = (i) => (i === on ? '<span class="tag">✓ 拟选</span>' : voting && v.options[i].mine ? '<span class="tag own">你的图</span>' : '');
    const c = COPY[v.phase];
    const chosenText = on < 0 ? '' : v.phase === 'compose' ? `「${text(v.draft.line)}」` : voting ? `投给 ${on + 1} 号` : `交第 ${on + 1} 张`;
    const idle = voting ? (seats()[v.speaker].kind === 'ai' && X.levelOf(game) !== 'hard' ? `${who}出题，多半从${D.ai.favorite(v.speaker, game.guest)}想起。` : '拿不准就点放大镜细看。') : bots() ? `${tastes()}。` : v.phase === 'compose' ? '别太直白，也别让人全都猜不到。' : '挑一张能骗到人的。';
    const long = v.publicLine && Array.from(D.lineOf(v.publicLine).text).length > 12; // 可能折成两行，图卡让出一行
    app.innerHTML = `<section class="screen pick${long ? ' long' : ''}">${seatsHtml(v)}
      <div class="ask">${head}</div>
      <div class="hand n${cards.length}">${cards.map((id, i) => `<div class="cell"><button class="card${i === on ? ' picked' : ''}" data-act="${v.phase === 'compose' ? 'open' : 'pick'}" data-i="${i}" aria-label="${label(id, i)}">${stamp(id, false)}${hueTag(id)}${voting ? `<span class="no">${i + 1}</span>` : ''}${tag(i)}</button>${v.phase === 'compose' ? '' : zoomBtn(i, voting ? `${i + 1} 号` : `第 ${i + 1} 张`)}</div>`).join('')}</div>
      <div class="draft" aria-live="polite"><span class="mini" aria-hidden="true">${on >= 0 ? stamp(cards[on], false) : ''}</span>${!v.canAct ? '<p class="note">先猜猜哪张会抢走你的票，再揭晓。</p>' : on >= 0 ? `<p class="q">${chosenText}</p><button class="link" data-act="clear" aria-label="取消拟选">取消</button>` : `<p class="note">${idle}</p>`}</div>
      <div class="bar">${MENU}${v.canAct ? `<button class="btn main" data-act="ask" ${on >= 0 ? '' : 'disabled'}>${on >= 0 ? c.pick(on) : v.phase === 'compose' ? '先点开一张图' : '先点一张图'}</button>` : '<button class="btn main" data-act="open-votes">揭晓投票</button>'}</div></section>`;
  }

  function scoreTable(h) {
    const why = (r, i) => (i === h.speaker ? (r.base ? '部分猜中' : h.outcome === 'all' ? '全猜中' : '没人猜中') : r.hit && r.base === 3 ? '猜中' : r.base ? '基础' : '没猜中');
    return `<table class="score"><caption class="sr">本轮得分</caption><thead><tr><th scope="col">座位</th><th scope="col">猜中／基础</th><th scope="col">诱饵</th><th scope="col">本轮</th><th scope="col">总分</th></tr></thead><tbody>${h.rows.map((r, i) =>
      `<tr class="s${i}"><th scope="row">${seatName(i)}</th><td>${why(r, i)} ${r.base}</td><td>${i === h.speaker ? '—' : r.lure ? `${r.lure} 票 ${r.lure}` : '0'}</td><td>+${r.total}</td><td><b>${h.scores[i]}</b></td></tr>`).join('')}</tbody></table>`;
  }
  const RULE = {
    some: '有人猜中、有人没猜中：出题人和猜中的人各得 3 分。',
    all: '全猜中：出题人得 0 分，其他人各得 2 分。',
    none: '没人猜中：出题人得 0 分，其他人各得 2 分。'
  };
  /* 揭晓分三步：先亮票，再翻答案，最后计分。act 为 null 时整页已亮完；刷新、回看和减少动态效果时直接亮完。 */
  const VOTES = 1950, ANSWER = 1500; // 每步停留的毫秒数
  let act = null, actTimer = 0, shownAt = -999;
  function wait(n) { actTimer = setTimeout(() => { if (game && game.phase === 'reveal' && act === n) { if (n) shownAt = now(); play(n ? null : 1); } }, n ? ANSWER : VOTES); }
  function play(n) {
    clearTimeout(actTimer); act = n; if (n !== null) { wait(n); D.sound.play('answer'); } else chime();
    const on = document.activeElement, b = on && on.dataset && on.dataset.act; render();
    const to = (b === 'skip' || b === 'next') ? app.querySelector('.stick .main') : b === 'menu' && !menuBox.open ? app.querySelector('.menu') : !menuBox.open && app.querySelector('h1');
    if (to) { if (to.tagName === 'H1') to.tabIndex = -1; to.focus({ preventScroll: true }); }
  }
  let more = false; // 明细展开过就一直展开，不用每轮再点
  // 谁的图骗到了谁
  const fooled = (h) => `<ul class="fooled">${h.options.map((o, i) => { const by = o.author === h.speaker ? [] : h.votes.map((n, s) => (n === i ? s : -1)).filter((s) => s >= 0); return by.length ? `<li><b class="s${o.author}">${seatName(o.author)}</b><span>用 ${i + 1} 号骗到${by.map((s) => seats()[s].name).join('、')}</span><strong>+${by.length}</strong></li>` : ''; }).join('') || '<li><span>三张诱饵都没骗到人。</span></li>'}</ul>`;
  function renderReveal(v, moved) {
    const h = v.history[v.round - 1], last = v.round >= v.rounds;
    if (act !== null) { renderActs(v, h); return; }
    const card = (o, i) => {
      const voters = h.votes.map((n, s) => (n === i ? s : -1)).filter((s) => s >= 0), win = o.author === h.speaker;
      return `<button class="card${win ? ' picked' : ''}" data-act="open" data-i="${i}" aria-label="${i + 1} 号，${seats()[o.author].name}的图${win ? '，答案' : ''}，得票：${voters.map((s) => seats()[s].name).join('、') || '无'}">${stamp(o.card, false)}${hueTag(o.card)}<span class="no" aria-hidden="true">${i + 1}</span><span class="votes">${voters.map((s) => `<i class="s${s}" data-voter="${s}">${seats()[s].mark}</i>`).join('')}</span><span class="tag${win ? '' : ' own'}">${win ? '✓ 答案 ' : ''}<span class="who">${seatName(o.author)}</span></span></button>`;
    };
    app.innerHTML = `<section class="screen reveal"><div class="ask"><h1>${OUTCOME[h.outcome](h)}</h1><p class="q">「${phrase(h.line)}」</p></div>
      ${seatsHtml(v)}
      <div class="hand wide">${h.options.map(card).join('')}</div>
      <div class="side">${fooled(h)}<p class="note">${RULE[h.outcome]}${voiceSay(h)}</p>${teamHtml(h)}
      <details class="more"${more ? ' open' : ''}><summary><b>得分明细和投票原因</b></summary>${scoreTable(h)}<p class="note">每骗到一票，另加 1 分。</p>
      ${misses(h).length ? `<h2>为什么投错</h2><ul class="why">${misses(h).map((m) => `<li><b class="s${m.seat}">${seatName(m.seat)}</b> ${whyWrong(m)}</li>`).join('')}</ul>${misses(h).some((m) => m.why === 'guess' && m.shared.length) ? '<p class="note">写着“也许”的是游戏按图上内容的推测，不是本人的想法。</p>' : ''}` : ''}
      ${whyAll(h) ? `<h2>为什么全猜中</h2><p class="why-all">${whyAll(h)}</p>` : ''}
      <p class="note">${rarity(h)}</p>
      <h2>同一张图，还能读成</h2><p class="others">${D.ai.others(h).map((l) => `「${phrase(l)}」`).join('<br>')}</p></details>
      ${talk(h)}</div>
      <div class="bar stick">${MENU}<button class="btn main" data-act="next">${last ? '看总分' : '下一轮'}</button></div>
      <svg class="wires" aria-hidden="true"></svg></section>`;
    drawWires(moved);
  }
  // 前两步：版面与亮完后一致，图不会跳动。第一步只有票，作者和答案都不进页面
  function renderActs(v, h) {
    const open = act === 1, name = (i) => seats()[i].name;
    app.innerHTML = `<section class="screen reveal acting act${act}"><div class="ask"><h1>${open ? `答案是 ${h.options.findIndex((o) => o.author === h.speaker) + 1} 号` : '票投完了'}</h1><p class="q">「${phrase(h.line)}」</p></div>
      ${seatsHtml(v)}
      <div class="hand wide">${h.options.map((o, i) => {
        const voters = h.votes.map((n, s) => (n === i ? s : -1)).filter((s) => s >= 0), win = open && o.author === h.speaker;
        return `<div class="card${win ? ' picked' : ''}" role="img" aria-label="${i + 1} 号${win ? '，答案' : ''}，得票：${voters.map(name).join('、') || '无'}">${stamp(o.card, false)}${hueTag(o.card)}<span class="no">${i + 1}</span><span class="votes">${voters.map((s) => `<i class="s${s}" data-voter="${s}" style="animation-delay:${lag(s)}s">${seats()[s].mark}</i>`).join('')}</span>${open ? `<span class="tag${win ? '' : ' own'}">${win ? '✓ 答案 ' : ''}<span class="who">${seatName(o.author)}</span></span>` : ''}</div>`;
      }).join('')}</div>
      <div class="bar stick">${MENU}<button class="btn main" data-act="skip">直接看得分</button></div>
      <svg class="wires" aria-hidden="true"></svg></section>`;
    drawWires(!open);
  }
  const lag = (s) => (0.25 + s * 0.35).toFixed(2);
  // 三人、四人局的聊天引子：先问猜中的，再问猜错的
  function askCrowd(h) {
    const name = (i) => seats()[i].name, all = (l) => l.map(name).join('、'), who = humans().filter((i) => i !== h.speaker), no = (i) => `${h.votes[i] + 1} 号`;
    if (!isHuman(h.speaker)) return who.every((i) => h.votes[i] === h.votes[who[0]]) ? `三位都投了 ${no(who[0])}。你们看到的是同一个地方吗？` : `${who.map((i) => `${name(i)}投 ${no(i)}`).join('，')}。各自说说看到了什么。`;
    const right = who.filter((i) => h.options[h.votes[i]].author === h.speaker), wrong = who.filter((i) => !right.includes(i));
    if (!wrong.length) return `${all(right)}，是哪一处让你们认出来的？${name(h.speaker)}，下次打算怎么绕一点？`;
    if (!right.length) return `${name(h.speaker)}，配这句话时你想到了什么？${all(wrong)}，说说你们投的那张哪里像。`;
    return `${all(right)}，你${right.length > 1 ? '们' : ''}是怎么认出来的？${name(wrong[0])}，${no(wrong[0])}哪里像${name(h.speaker)}会选的？`;
  }
  // 揭晓后盖“最妙”章；多人局另有聊天引子
  function talk(h) {
    const gems = (note) => `<p class="note">${note}</p>
      <div class="gems" role="group" aria-label="最妙的一张">${h.options.map((o, i) => `<button class="thumb" data-act="gem" data-i="${i}" aria-pressed="${h.gem === i}" aria-label="${i + 1} 号最妙">${stamp(o.card, false)}<span class="no">${i + 1}</span>${h.gem === i ? '<span class="seal">妙</span>' : ''}</button>`).join('')}</div>`;
    const say = `<label class="say"><span>${party() ? '谁说了句妙的？记下来' : '你当时怎么想的？记一句'}</span><input id="say" type="text" maxlength="${X.SAY_MAX}" enterkeyhint="done" autocomplete="off" placeholder="终局回看时能看到" value="${esc(h.say || '')}"></label>`;
    if (!party()) return `<h2>哪张最妙</h2>${gems('答案也好，诱饵也好，喜欢哪张就盖个章，收进首页的剪贴簿。不计分。')}${say}`;
    const [a, b] = [0, 2], name = (i) => seats()[i].name, right = (i) => h.options[h.votes[i]].author === h.speaker;
    const ask = crowd() ? askCrowd(h) : h.speaker === a || h.speaker === b
      ? ((o) => `${name(h.speaker)}，配这句话时你想到了什么？${name(o)}，${right(o) ? '你是怎么认出来的？' : `${h.votes[o] + 1} 号哪里像${name(h.speaker)}会选的？`}`)(h.speaker === a ? b : a)
      : h.votes[a] === h.votes[b] ? `两位都投了 ${h.votes[a] + 1} 号。你们看到的是同一个地方吗？` : `${name(a)}投 ${h.votes[a] + 1} 号，${name(b)}投 ${h.votes[b] + 1} 号。各自说说看到了什么。`;
    return `<h2>聊两句</h2><p class="ask-each">${ask}</p>${gems('商量一下，给联想最妙的一张盖个章，收进首页的剪贴簿。不计分。')}${say}`;
  }
  // 从座位连到所投的图。上排直接相连，下排从两列之间的空隙走，不压住画面。
  function drawWires(animate) {
    const svg = app.querySelector('.wires'); if (!svg) return;
    const o = app.firstElementChild.getBoundingClientRect(), seats = app.querySelectorAll('.seats li'), cards = [...app.querySelectorAll('.card')];
    const hit = app.querySelector('.card.picked') ? -1 : null; // 答案翻开后，没猜中的线淡下去
    const top = cards[0].getBoundingClientRect(), mid = (top.right + cards[1].getBoundingClientRect().left) / 2 - o.x;
    svg.setAttribute('viewBox', `0 0 ${o.width} ${o.height}`);
    svg.innerHTML = [...app.querySelectorAll('[data-voter]')].map((c) => {
      const s = Number(c.dataset.voter), a = seats[s].getBoundingClientRect(), b = c.getBoundingClientRect(), low = cards.indexOf(c.closest('.card')) > 1;
      const x1 = a.x + a.width / 2 - o.x, y1 = a.bottom - o.y, x2 = b.x + b.width / 2 - o.x, y2 = b.y - o.y, lane = mid + (s - 1.5) * 3, yt = top.y - o.y, bend = (cards[2].getBoundingClientRect().y + top.bottom) / 2 - o.y;
      const d = low ? `M${x1} ${y1}C${x1} ${yt} ${lane} ${y1} ${lane} ${yt + 6}V${bend - 6}Q${lane} ${bend} ${x2} ${y2}` : `M${x1} ${y1}C${x1} ${y1 + 16} ${x2} ${y1} ${x2} ${y2}`;
      return `<path class="s${s}${animate ? ' go' : ''}${hit === null || c.closest('.picked') ? '' : ' miss'}" style="animation-delay:${lag(s)}s" pathLength="1" d="${d}"/>`;
    }).join('');
  }
  // 三人、四人局的终局小结：两两之间谁最懂谁，另发两个小奖
  function bondsCrowd(v) {
    const n = (i) => seats()[i].name, H = humans(), all = (l) => l.map(n).join('、');
    const rows = H.flatMap((a, k) => H.slice(k + 1).map((b) => ({ a, b, r: X.bond(v.history, a, b) }))).sort((x, y) => y.r.read - x.r.read), top = rows[0].r.read, best = rows.filter((x) => x.r.read === top), { guess, lure } = X.honours(v.history);
    const say = !top ? '这一局谁也没猜中谁。翻翻下面的回看，问问当时在想什么。' : best.length === rows.length ? `每两位都对上了 ${top} 次，不分上下。` : `最懂彼此的是${best.map((x) => `${n(x.a)}和${n(x.b)}`).join('，还有')}，${rows[0].r.asked} 次机会对上了 ${top} 次。`;
    return `<h2>谁懂谁</h2><p class="bond">${say}</p><ul class="why pairs">${rows.map(({ a, b, r }) => `<li><b>${n(a)}和${n(b)}</b><span>对上 ${r.read} 次</span></li>`).join('')}</ul>
      <h2>本局小奖</h2><ul class="why honours"><li><b>猜得最准</b> ${guess.n ? `${all(guess.who)}，${guess.who.length > 1 ? '各' : ''}猜中 ${guess.n} 次。` : '这次空着，没有人猜中过。'}</li><li><b>最会骗人</b> ${lure.n ? `${all(lure.who)}，${lure.who.length > 1 ? '各' : ''}骗到 ${lure.n} 票。` : '这次空着，没有人骗到票。'}</li></ul>`;
  }
  // 终局小结：出题人与猜题人之间懂了几回。双人局只看两位真人，单人局逐一看三台机器
  function bonds(v) {
    if (crowd()) return bondsCrowd(v);
    const duo = party(), n = (i) => seats()[i].name, a = 0;
    const row = (b) => { const r = X.bond(v.history, a, b); return { b, r, li: `<li><b class="s${b}">${n(a)}和${n(b)}</b> ${n(b)}猜中${n(a)} ${r.ab.read} 次，${n(a)}猜中${n(b)} ${r.ba.read} 次。${duo && r.ab.fooled + r.ba.fooled ? `${n(b)}被${n(a)}的图骗走 ${r.ab.fooled} 票，${n(a)}被${n(b)}的图骗走 ${r.ba.fooled} 票。` : ''}</li>` }; };
    const rows = (duo ? [2] : [1, 2, 3]).map(row), top = Math.max(...rows.map((x) => x.r.read)), best = rows.filter((x) => x.r.read === top), all = rows[0].r.asked;
    const say = duo ? [`${all} 次机会，一次也没对上。翻翻下面的回看，问问对方当时在想什么。`, `${all} 次机会，对上了 ${top} 次。还有不少话没说开。`, `${all} 次机会，对上了 ${top} 次。一半靠懂，一半靠猜。`, `${all} 次机会，对上了 ${top} 次。你们常常看到同一处。`, `${all} 次机会，次次都对上了。`][Math.ceil(4 * top / all)]
      : top ? `和你最合拍的是${best.map((x) => n(x.b)).join('、')}，${all} 次机会对上了 ${top} 次。` : '这一局，你和谁都没对上。';
    const caught = duo ? v.history.filter((h) => h.speaker % 2 === 0 && h.rows[2 - h.speaker].hit) : [];
    return `<h2>谁懂谁</h2><p class="bond">${say}</p><ul class="why">${rows.map((x) => x.li).join('')}</ul>${caught.length ? `<p class="caught">${caught.map((h) => `<span>${n(2 - h.speaker)}接住了${n(h.speaker)}的「${text(h.line)}」</span>`).join('')}</p>` : ''}`;
  }
  // 合作局的配合：出的题各落在哪一类，最漂亮的一轮，再给一条下次的打法。只说发生过的事，不评价人
  function duetHtml(v) {
    const d = B.duet(v.history), n = (i) => seats()[i].name, KIND = [['pure', '只有队友懂'], ['some', '队友懂，机器懂一台'], ['leak', '队友懂，机器也全懂'], ['lost', '队友没懂']];
    const tip = d.leak >= 1 && d.leak >= d.lost ? '有的句子机器也全看懂了。下次少写图里的东西，多用只有你们知道的事。' : d.lost > d.pure + d.some ? '队友没接住的多一些。下次挑一处对方也会先看到的地方来写。' : d.friendly > 1 ? '交图时想想队友会不会上当，自己人被骗走就少一次猜中的机会。' : d.right * 2 < d.heard ? '机器出的题丢分多。它们出题多半有偏好，先想想是谁出的。' : '配合得很顺。想再难一点，就把机器调高一档。';
    const li = (m, small) => `<li>${stamp(m.card)}<span><small>第 ${m.round} 轮，${small}</small><b>「${text(m.line)}」</b></span></li>`;
    return `<h2>这一局的配合</h2><p class="bond">你们出了 ${d.said} 道题，队友看懂 ${d.said - d.lost} 道。机器出的题，两位一共猜了 ${d.heard} 次，中了 ${d.right} 次。</p>
      <ul class="duet">${KIND.map(([k, t]) => `<li class="${k}"><span>${t}</span><i aria-hidden="true">${'<b></b>'.repeat(d[k])}</i><strong>${d[k]} 道</strong></li>`).join('')}</ul>
      ${d.best || d.trip ? `<ul class="gem-list moments">${d.best ? li(d.best, d.best.kind === 'pure' ? `只有${n(d.best.b)}看懂了${n(d.best.a)}` : `${n(d.best.b)}看懂了${n(d.best.a)}，机器只懂一台`) : ''}${d.trip ? li(d.trip, `${n(d.trip.to)}被${n(d.trip.from)}的图骗走了`) : ''}</ul>` : ''}<p class="note">${tip}</p>`;
  }
  // 跨局的默契。这一局没计进去时，说清楚是同牌重玩还是没填称呼
  function bondsLong() {
    const t = seats(), H = humans(), list = bondBook(), known = H.filter((i) => B.named(t[i].name)); if (!canSave) return '';
    if (known.length < 2) return `<p class="note">想看长期的默契，下次开局时${H.length > 2 ? '至少两位' : '两位都'}填上自己的称呼。</p>`;
    const rows = known.flatMap((a, k) => known.slice(k + 1).map((b) => B.find(list, t[a].name, t[b].name))).filter(Boolean); if (!rows.length) return '';
    const replay = !rows.some((p) => p.games.some((g) => g.id === game.gameId));
    return `<h2>一直以来</h2><ul class="why long">${rows.map((p) => { const x = B.sum(p); return `<li><b>${p.a}和${p.b}</b> ${x.n > 1 ? `一起玩过 ${x.n} 局，${x.asked} 次机会对上 ${x.read} 次。${B.verdict(x)}` : '第一次记进默契簿，下次再玩接着累计。'}</li>`; }).join('')}</ul>${replay ? '<p class="note">同一副牌重玩，答案都见过了，这局没有计进去。</p>' : ''}<button class="link" data-act="bonds">翻开默契簿</button>`;
  }
  const said = (h) => (h.say ? `<p class="said">${esc(h.say)}</p>` : '');
  // 本局瞬间：骗人最多的一张，和只有一人看懂的一轮
  function momentsHtml(v) {
    const { decoy, only } = X.moments(v.history), n = (i) => seats()[i].name, li = (m, small) => `<li>${stamp(m.card)}<span><small>第 ${m.round} 轮，${small}</small><b>「${text(m.line)}」</b></span></li>`;
    return decoy || only ? `<h2>本局瞬间</h2><ul class="gem-list moments">${decoy ? li(decoy, `${n(decoy.seat)}用这张骗到 ${decoy.n} 个人`) : ''}${only ? li(only, `只有${n(only.seat)}看懂了${n(only.speaker)}`) : ''}</ul>` : '';
  }
  // 同一句话，两个人认准了不同的图：并排摆出来，由他们自己聊
  // 默契纪念卡：两个人、几次机会对上几次，配上想到两处的两张图。单人局里的“你”写成“我”，发给别人才读得通
  function keepsake(x) {
    const n = (i) => (seats()[i].name === '你' ? '我' : seats()[i].name), r = X.bond(game.history, x.a, x.b), tags = x.common.filter((t) => t !== '人'), two = x.cards.length > 1;
    return { title: (n(x.b) === '我' ? [x.b, x.a] : [x.a, x.b]).map(n).join('和'), sub: `${r.asked} 次机会，对上 ${r.read} 次`, cards: x.cards, line: x.line,
      caps: two ? [`${n(x.a)}${x.kind === 'meant' ? '想的' : '看到的'}是这张`, `${n(x.b)}看到的是这张`] : [`${n(x.b)}接住了${n(x.a)}的这一句`],
      note: !two ? '同一句话，想到一处' : tags.length ? `同一句话，想到两处。两张图里都有${list(tags.slice(0, 4))}` : '同一句话，想到两处' };
  }
  const keepBtn = (k) => `<button class="link" data-act="poster" data-pair="${k}">做成纪念卡</button>`;
  function apartHtml() {
    const l = B.apart(game), n = (i) => seats()[i].name; if (!l.length) return B.caught(game) ? `<p>${keepBtn('caught')}</p>` : '';
    return `<h2>同一句话，想到两处</h2><ul class="apart">${l.map((x, k0) => { const tags = x.common.filter((t) => t !== '人'), cap = x.kind === 'meant' ? ['想的是', '看到的是'] : ['看到的是', '看到的是']; return `<li><p><small>第 ${x.round} 轮</small><b>「${text(x.line)}」</b></p><div>${x.cards.map((c, k) => `<figure>${stamp(c)}<figcaption class="s${k ? x.b : x.a}"><b>${seatName(k ? x.b : x.a)}</b>${cap[k]}这张</figcaption></figure>`).join('')}</div><p class="note">${tags.length ? `两张图里都有${list(tags)}。` : '两张图几乎没有一样的东西，却都接得住这句话。'}</p>${keepBtn(k0)}</li>`; }).join('')}</ul>`;
  }
  const posterBtn = (x, back) => `<button class="link" data-act="poster" data-card="${x.card}" data-line="${esc(x.line)}" data-day="${x.day}"${back ? ' data-back="1"' : ''}>做成图片</button>`;
  function renderOver(v) {
    const top = Math.max(...v.scores), wins = seats().map((_, i) => i).filter((i) => v.scores[i] === top);
    const rank = v.scores.map((n, i) => ({ n, i, place: 1 + v.scores.filter((x) => x > n).length })).sort((a, b) => b.n - a.n || a.i - b.i);
    const title = wins.length > 1 ? `${wins.map((i) => seats()[i].name).join('、')}并列第一` : `${seats()[wins[0]].name}赢了这一局`;
    const two = X.sides(v.scores), won = two[0] - two[1];
    app.innerHTML = `<section class="screen over"><div class="ask"><h1>${!game.team ? title : won > 0 ? `${pair()}赢了机器` : won ? '这一局机器赢了' : '和机器打平了'}</h1></div>
      ${game.team ? `<ol class="rank sides">${[[pair(), two[0]], ['阿灯和石头', two[1]]].map(([n, x]) => `<li${x === Math.max(...two) ? ' class="top"' : ''}><b>${n}</b><strong>${x} 分</strong></li>`).join('')}</ol><h2>各自得分</h2>` : ''}
      <ol class="rank">${rank.map((r) => `<li class="s${r.i}${r.n === top ? ' top' : ''}"><span>第 ${r.place} 名</span><b>${seatName(r.i)}</b><strong>${r.n} 分</strong></li>`).join('')}</ol>
      ${game.week ? weekHtml() : ''}
      ${game.team ? duetHtml(v) : ''}
      ${momentsHtml(v)}
      ${bonds(v)}
      ${apartHtml()}
      ${party() ? bondsLong() : ''}
      ${v.history.some((h) => h.gem !== undefined) ? `<h2>最妙的联想</h2><ul class="gem-list">${v.history.filter((h) => h.gem !== undefined).map((h) => `<li>${stamp(h.options[h.gem].card)}<span><small>第 ${h.round} 轮，${seats()[h.options[h.gem].author].name}的图</small><b>「${text(h.line)}」</b>${said(h)}<span class="ops">${posterBtn({ card: h.options[h.gem].card, line: h.line, day: today() })}</span></span></li>`).join('')}</ul>` : ''}
      <h2>本局回看</h2>
      ${v.history.map((h) => { const a = h.options.find((o) => o.author === h.speaker); return `<details><summary>${stamp(a.card)}<span><small>第 ${h.round} 轮，${seats()[h.speaker].name}出题，${h.hits} 人猜中</small><b>「${text(h.line)}」</b></span></summary>
        ${said(h)}<ul>${h.votes.map((n, s) => (n === null ? '' : `<li>${seatName(s)} 投 ${n + 1} 号，${h.options[n].author === h.speaker ? '猜中' : `是${seats()[h.options[n].author].name}的图。${whyWrong(D.ai.explain(h, s, game.mode, game.level, game.guest))}`}</li>`)).join('')}</ul><p class="note">${whyAll(h)}${rarity(h)}</p>${scoreTable(h)}</details>`; }).join('')}
      <div class="bar stick">${MENU}<button class="btn ghost" data-act="again">同牌重玩</button><button class="btn main" data-act="new">换一局</button></div></section>`;
  }

  /* 大图预览：翻看不耗牌。出题时点句子写入草稿；交图和投票时只是看，按下确认才选定正在看的这张 */
  const stage = () => (lesson ? 'lesson' : daily ? `daily${daily.d.day}${daily.at}${daily.open}` : game.gameId + game.round + game.phase);
  function renderPreview() {
    const v = view(), cards = pool(v), id = cards[shown], compose = v.phase === 'compose', numbered = !!v.options;
    const used = v.history.map((h) => h.line);
    preview.classList.toggle('plain', !compose);
    $('pv-title').textContent = numbered ? `${shown + 1} 号，共 ${cards.length} 张` : `第 ${shown + 1} 张，共 ${cards.length} 张`;
    $('pv-art').innerHTML = stamp(id) + hueTag(id); if (hues) $('pv-art').querySelector('svg').setAttribute('aria-label', altOf(id));
    $('pv-lines').innerHTML = compose ? `<label class="own"><span>自己写一句${X.free(X.kindOf(game)) ? '，只有你们懂的也行' : ''}</span><input id="pv-own" type="text" maxlength="${D.OWN_MAX}" enterkeyhint="done" autocomplete="off" placeholder="最多 ${D.OWN_MAX} 字" aria-describedby="pv-read"><small id="pv-read" role="status"></small></label>` + D.linesFor(id).map((l) => `<button class="slip" data-act="line" data-line="${l.id}"${used.includes(l.id) ? ' disabled' : ''}><i aria-hidden="true">✓</i><span>${l.text}</span><small>${used.includes(l.id) ? '本局用过' : D.styleOf(l.id)}</small></button>`).join('') : `<p class="pv-q">「${phrase(v.publicLine)}」</p>`;
    if (compose) { $('pv-lines').setAttribute('role', 'group'); $('pv-lines').setAttribute('aria-label', '自己写一句，或从六句里选'); } else { $('pv-lines').removeAttribute('role'); $('pv-lines').removeAttribute('aria-label'); }
    $('pv-lines').scrollTop = 0;
    // 交图、投票、回看时，大图下方放四张小图对照，点哪张看哪张
    $('pv-strip').innerHTML = compose ? '' : cards.map((c, i) => `<button class="thumb" data-act="pv-go" data-i="${i}" aria-label="看${numbered ? `${i + 1} 号` : `第 ${i + 1} 张`}"${i === shown ? ' aria-current="true"' : ''}>${stamp(c, false)}${numbered ? `<span class="no">${i + 1}</span>` : ''}</button>`).join('');
    $('pv-back').textContent = numbered ? '返回四张图' : '返回手牌';
    for (const b of preview.querySelectorAll('.icon')) b.disabled = cards.length < 2;
    $('pv-send').hidden = !v.canAct;
    if ($('pv-own') && v.draft && v.draft.card === id && v.draft.line.startsWith('w:')) $('pv-own').value = v.draft.line.slice(2);
    readOwn(); markLines();
  }
  // 自写句下方的提示：机器认得哪些词，哪些和这张图沾边。只有出题人看得到
  function readOwn() {
    const box = $('pv-own'); if (!box) return;
    if (!bots()) { $('pv-read').textContent = '写什么都行。别太直白，也别让人全都猜不到。'; return; }
    const duo = X.free(X.kindOf(game)), t = D.cleanLine(box.value), l = t && D.lineOf('w:' + t), known = l ? D.tagsOf(l) : [], near = l ? X.touches(view().hand[shown], l) : [];
    $('pv-read').textContent = !t ? (duo ? '机器只认得常见的词，认不出就乱猜。' : '至少写一个机器认得、和图沾边的词，如“灯”“回家”“红色”。')
      : near.length ? `机器认得${list(known)}，其中${list(near)}和图沾边。${near.length > 3 ? '沾得多，机器容易猜中。' : ''}`
        : known.length ? `机器认得${list(known)}，和这张图不沾边。${duo ? '' : '再加个词。'}` : `机器一个词也没认出来。${duo ? '它会乱猜。' : '再加个词。'}`;
  }
  function markLines() {
    const v = view(), d = v.draft, b = $('pv-send');
    if (v.phase === 'compose') {
      const here = d && d.card === v.hand[shown];
      for (const s of $('pv-lines').querySelectorAll('.slip')) s.setAttribute('aria-pressed', String(!!here && d.line === s.dataset.line));
      const own = $('pv-own'); if (own) { own.parentNode.classList.toggle('on', !!here && d.line.startsWith('w:')); if (here && !d.line.startsWith('w:') && D.cleanLine(own.value)) $('pv-read').textContent = '现在选的是下面的句子，寄出的是那一句，不是这里写的。'; else readOwn(); }
      b.disabled = !here; b.textContent = here ? COPY.compose.pick() : '先写或选一句';
    } else if (v.canAct) {
      const mine = v.phase === 'vote' && v.options[shown].mine;
      b.disabled = mine; b.textContent = mine ? '这是你的图' : COPY[v.phase].pick(shown);
    }
  }
  const choose = (v, i) => send('draft', v.phase === 'vote' ? { no: i } : { card: v.hand[i] });
  function step(n) { const c = pool(view()).length; if (c < 2) return; shown = (shown + n + c) % c; renderPreview(); }

  function sheet(title, body, bar) { $('mn-title').textContent = title; $('mn-body').innerHTML = body; $('mn-bar').innerHTML = bar; menuBox.showModal(); $('mn-bar').querySelector('[data-act=menu-close],[data-act=album],[data-act=shelf],[data-act=shelf-open]').focus(); guard(); }
  const teamNote = () => (team ? TEAM_RULE : '四个人各算各的分，最高的赢。');
  const ballotNote = () => { const n = game ? X.PEOPLE[game.mode] : X.PEOPLE[people]; return ballot === 'table' ? `交完图把手机放桌上，数三下同时伸手。一轮约传 ${n === 3 ? 3 : 4} 次。` : `各自偷偷投，一轮约传 ${n === 3 ? 5 : 6} 次。`; };
  const ballotHtml = () => `<div class="length" role="group" aria-label="怎么投票">${[['table', '一起指'], ['pass', '轮流投']].map(([k, t]) => `<button data-act="ballot" data-n="${k}" aria-pressed="${k === ballot}"><b>${t}</b></button>`).join('')}</div><p id="ballot-note">${ballotNote()}</p>`;
  // 多人开局的表单：几个人、怎么称呼、怎么算赢
  function setup(list) {
    const n = X.PEOPLE[people], who = list || names(n), choice = (act, items, on) => items.map(([t, k]) => `<button data-act="${act}" data-n="${k}" aria-pressed="${k === on}"><b>${t}</b></button>`).join('');
    return `<div class="length three" role="group" aria-label="几个人玩">${choice('people', [['两人', 'duo'], ['三人', 'trio'], ['四人', 'quad']], people)}</div>
      <div class="names">${who.map((x, i) => `<label><span>第${'一二三四'[i]}位${i ? '' : '，先出题'}</span><input id="name-${i}" type="text" maxlength="4" autocomplete="off" value="${x}"></label>`).join('')}</div>
      ${n === 2 ? `<p>最多四个字。阿灯和石头由机器来当。</p><div class="length" role="group" aria-label="怎么算赢">${choice('team', [['各算各的', 0], ['两人一队', 1]], Number(team))}</div><p id="team-note">${teamNote()}</p>`
        : `<p>按围坐的顺序填，手机多半只用递给邻座。${n === 3 ? '阿灯由机器来当。' : '四位都是真人，没有机器。'}</p>${ballotHtml()}<p>${rounds === 8 ? '第一次玩，建议先回首页选 4 轮。' : ''}</p>`}`;
  }
  const typed = (n) => Array.from({ length: n }, (_, i) => ($('name-' + i) ? $('name-' + i).value : ''));
  let posterUrl = '', posterFile = null;
  function newBook(seed, mode, who, pack) { book = W.create(seed, 'b' + randomSeed().toString(36), mode, who, pack); held = false; hint = 0; bookSave(); guard(); render(true); }
  const acts = {
    start(b) {
      const mode = b.dataset.mode === 'solo' ? 'solo' : people; // 表单里可能改过人数
      const old = paused && paused.phase !== 'over', many = mode !== 'solo', n = X.PEOPLE[mode];
      if (!menuBox.open && (old || many)) {
        sheet(old ? `要放弃第 ${paused.round} 轮吗？` : '几位一起玩？', `${old ? '<p>开了新局，原来那局就不能再续。</p>' : ''}${many ? `<div id="setup">${setup()}</div>` : ''}`,
          `<button class="btn main" data-act="start" data-mode="${mode}">${old ? '开新局' : '开局'}</button><button class="btn ghost" data-act="menu-close">再想想</button>`);
        return;
      }
      const who = many ? X.cleanNames(typed(n), n) : undefined;
      if (many) try { localStorage.setItem(NAMES, JSON.stringify(who.concat(names(4).slice(n)))); } catch (e) { /* 记不住就下次再填 */ }
      if (menuBox.open) menuBox.close();
      const q = new URLSearchParams(location.search).get('seed'); start(/^\d{1,10}$/.test(q || '') ? Number(q) : randomSeed(), mode, who, rounds, mode === 'duo' && team, level, theme);
    },
    people(b) { // 换人数时留住已经填好的称呼
      const had = typed(X.PEOPLE[people]), n = X.PEOPLE[b.dataset.n]; people = b.dataset.n;
      try { localStorage.setItem(PARTY, people); } catch (e) { /* 记不住就下次再选 */ }
      $('setup').innerHTML = setup(X.cleanNames(had.concat(names(4).slice(had.length)).slice(0, n), n));
      $('setup').querySelector(`[data-n=${people}]`).focus(); const go = app.querySelector('[data-act=start]:not([data-mode=solo])'); if (go) go.dataset.mode = people;
    },
    team(b) {
      team = b.dataset.n === '1';
      try { localStorage.setItem(TEAM, team ? '1' : '0'); } catch (e) { /* 记不住就下次再选 */ }
      for (const x of menuBox.querySelectorAll('[data-act=team]')) x.setAttribute('aria-pressed', String(x === b));
      $('team-note').textContent = teamNote();
    },
    ballot(b) {
      if (b.dataset.n === ballot) return;
      if (game && crowd() && game.phase === 'vote') { me = null; wipePoints(); }
      ballot = b.dataset.n; count = null; clearTimeout(countTimer);
      try { localStorage.setItem(BALLOT, ballot); } catch (e) { /* 记不住就下次再选 */ }
      for (const x of menuBox.querySelectorAll('[data-act=ballot]')) x.setAttribute('aria-pressed', String(x === b));
      $('ballot-note').textContent = ballotNote(); if (game) render();
    },
    'tb-count'() { countdown(3); },
    'tb-pick'(b) {
      const i = voters().find((s) => pointed(s) === null), no = Number(b.dataset.i); if (i === undefined) return;
      if (!send('draft', { seat: i, no })) { toast(`${seats()[i].name}不能投这张，请换一张`); return; }
      $('toast').textContent = ''; count = 0; render(); app.querySelectorAll('.card')[no].focus({ preventScroll: true });
    },
    'tb-redo'() { wipePoints(); count = 0; render(); app.querySelector('.card').focus({ preventScroll: true }); },
    'tb-open'() {
      const l = voters(); if (l.some((i) => pointed(i) === null)) return;
      for (const i of l) send('lock', { seat: i });
      D.sound.play('send'); advance(false, true);
    },
    prefs() { sheet('设置', `<div class="helps">${soundBtn()}${hueBtn()}</div><p>颜色名打开后，每张图的右上角会写出它的主要颜色。分不清颜色，或屏幕偏色时用。</p>`, '<button class="btn main" data-act="menu-close">好了</button>'); },
    hues(b) {
      hues = !hues; b.textContent = `颜色名${hues ? '开' : '关'}`; b.setAttribute('aria-pressed', String(hues));
      try { localStorage.setItem(HUES, hues ? '1' : '0'); } catch (e) { /* 记不住就下次再开 */ }
      render();
    },
    sound(b) { D.sound.set(!D.sound.on()); b.textContent = `声音${D.sound.on() ? '开' : '关'}`; D.sound.play('seal'); },
    rounds(b) {
      rounds = Number(b.dataset.n);
      try { localStorage.setItem(ROUNDS, rounds); } catch (e) { /* 记不住就下次再选 */ }
      for (const x of app.querySelectorAll('[data-act=rounds]')) x.setAttribute('aria-pressed', String(x === b));
    },
    level(b) {
      level = b.dataset.n;
      try { localStorage.setItem(LEVEL, level); } catch (e) { /* 记不住就下次再选 */ }
      for (const x of app.querySelectorAll('[data-act=level]')) x.setAttribute('aria-pressed', String(x === b));
    },
    theme(b) {
      theme = b.dataset.n;
      try { localStorage.setItem(THEME, theme); } catch (e) { /* 记不住就下次再选 */ }
      for (const x of app.querySelectorAll('[data-act=theme]')) x.setAttribute('aria-pressed', String(x === b));
      toast(theme ? `多发${D.THEMES[theme].about}的图` : `${D.CARDS.length} 张图里随便发`);
    },
    write(b) {
      const old = bookLoad();
      if (old && b.dataset.act === 'write') sheet('接着写上次那本？', `<p>${X.PEOPLE[old.mode] > 1 ? `${writersOf(old)}一起写的，` : ''}写到第 ${old.pages.length + (old.phase === 'open' ? 0 : 1)} 张。新开一本，旧的就没了。</p>${shelfLink()}`, '<button class="btn main" data-act="wr-resume">接着写</button><button class="btn ghost" data-act="wr-new">新开一本</button><button class="btn ghost menu" data-act="menu-close">返回</button>');
      else sheet('同图异梦', `<p>看同一张图，各写一句，再猜哪句是谁写的。一本三张图，没有分数。</p><div id="setup">${writeSetup()}</div>${shelfLink()}`, '<button class="btn main" data-act="wr-start">开始写</button><button class="btn ghost" data-act="menu-close">返回</button>');
    },
    'wr-new'(b) { menuBox.close(); acts.write(b); },
    'wr-people'(b) { // 换人数时留住已经填好的称呼
      const had = typed(X.PEOPLE[writers]).filter(Boolean), n = X.PEOPLE[b.dataset.n]; writers = b.dataset.n;
      try { localStorage.setItem(WRITERS, writers); } catch (e) { /* 记不住就下次再选 */ }
      $('setup').innerHTML = writeSetup(X.cleanNames(had.concat(names(4).slice(had.length)).slice(0, n), n)); $('setup').querySelector(`[data-n=${writers}]`).focus();
    },
    'wr-start'() {
      const n = X.PEOPLE[writers], who = n > 1 ? X.cleanNames(typed(n), n) : undefined;
      if (who) try { localStorage.setItem(NAMES, JSON.stringify(who.concat(names(4).slice(n)))); } catch (e) { /* 记不住就下次再填 */ }
      const q = new URLSearchParams(location.search).get('seed'); menuBox.close(); newBook(/^\d{1,10}$/.test(q || '') ? Number(q) : randomSeed(), writers, who, theme);
    },
    'wr-again'() { newBook(randomSeed(), book.mode, book.names, book.theme); },
    'wr-resume'() { const b = bookLoad(); menuBox.close(); if (!b) { render(); return; } book = b; held = false; guard(); render(true); },
    'wr-take'() { held = true; guard(); render(true); },
    'wr-hint'() { hint++; $('wr-hint').textContent = hintNow(); },
    'wr-swap'() { if (bookSend('swap')) { guard(); render(true); } else toast('图都翻完了'); },
    'wr-write'() { if (bookSend('write', { text: book.draft })) { D.sound.play('send'); held = false; guard(); render(true); } },
    'wr-open'() { if (bookSend('open')) { D.sound.play('answer'); guard(); render(true); } },
    'wr-guess'(b) { const i = Number(b.dataset.i); if (book.phase !== 'guess') return; guessNext(i); render(); app.querySelector(`[data-act=wr-guess][data-i="${i}"]`).focus({ preventScroll: true }); },
    'wr-gem'(b) { const no = Number(b.dataset.i); if (!bookSend('gem', { no })) return; if (book.pages[book.pages.length - 1].gem === no) D.sound.play('seal'); render(); app.querySelector(`[data-act=wr-gem][data-i="${no}"]`).focus({ preventScroll: true }); },
    'wr-next'() { const p = book.pages[book.pages.length - 1]; if (!bookSend('next')) return; if (p.gem !== undefined) keep(p.card, p.lines[p.gem]); if (book.phase === 'over') { D.sound.play('over'); putShelf(W.shelve(shelf(), book, today())); } held = false; guard(); render(true); },
    'wr-out'() { if (book.phase === 'over') bookDrop(); book = null; held = false; guard(); render(true); },
    daily() { const d = D.daily.of(today()), r = dailyRecord(d); daily = { d, r, at: r.picks.length, no: -1, open: false }; guard(); render(true); },
    'dl-next'() { daily.at++; daily.no = -1; daily.open = false; if (daily.at > 2) D.sound.play('over'); guard(); render(true); },
    'dl-out'() { daily = null; guard(); render(true); },
    'dl-share'() { shareText(dailyShare()); },
    weekly() {
      const w = K.of(today()), l = weeks(), x = K.find(l, w.week), t = D.THEMES[w.theme], old = paused && paused.phase !== 'over', mine = old && paused.week === w.week, past = l.filter((y) => y.week !== w.week).slice(0, 6);
      sheet(`第 ${w.no} 周：${t.name}`, `<p>多发${t.about}的图。四轮单人局，机器是普通水平。</p><p>这一周，大家拿到的牌都一样。只记第一次玩完的成绩，下周一换新的。</p>${x ? weekTally(x) : ''}${old && !mine && !x ? `<p>你还有一局停在第 ${paused.round} 轮，现在开始，那局就不能再续。</p>` : ''}${past.length ? `<h3>前几周</h3><ul class="why">${past.map((y) => `<li><b>${weekName(y)}</b> ${y.score} 分，第 ${y.place} 名</li>`).join('')}</ul>` : ''}`,
        `${x ? `<button class="btn main" data-act="wk-share" data-n="${w.week}">分享成绩</button>` : mine ? `<button class="btn main" data-act="wk-resume">继续第 ${paused.round} 轮</button>` : '<button class="btn main" data-act="wk-start">开始</button>'}<button class="btn ghost" data-act="menu-close">返回</button>`);
    },
    'wk-start'() { menuBox.close(); game = K.game(K.of(today()), 'g' + randomSeed().toString(36)); paused = null; me = 0; advance(); },
    'wk-resume'() { menuBox.close(); acts.resume(); },
    'wk-share'(b) { const x = K.find(weeks(), b.dataset.n); if (menuBox.open) menuBox.close(); if (x) shareText(weekShare(x)); },
    resume() { game = paused; paused = null; me = party() ? null : 0; advance(); },
    reclaim() {
      away = false; game = load();
      if (!game) { me = 0; guard(); render(true); return; }
      me = party() ? null : 0; advance();
    },
    lesson() { lesson = { step: 'vote', no: -1, say: '' }; guard(); render(true); },
    'ls-card'(b) { lesson.no = Number(b.dataset.i); render(); app.querySelectorAll('.card')[lesson.no].focus({ preventScroll: true }); },
    'ls-vote'() { lesson.step = 'score'; D.sound.play(lesson.no ? 'plain' : 'good'); guard(); render(true); },
    'ls-write'() { lesson.step = 'write'; guard(); render(true); },
    'ls-say'(b) {
      lesson.say = b.dataset.k; if (lesson.say === 'some') { learned = true; try { localStorage.setItem(LEARNED, '1'); } catch (e) { /* 记不住就下次还亮着 */ } }
      D.sound.play(lesson.say === 'some' ? 'good' : 'plain'); render(); app.querySelector(`[data-k=${lesson.say}]`).focus({ preventScroll: true });
    },
    'ls-out'() { lesson = null; guard(); render(true); },
    'ls-play'(b) { lesson = null; guard(); render(true); acts.start(b); },
    album() {
      if (menuBox.open) menuBox.close();
      const l = album();
      sheet('剪贴簿', l.length ? `<p>你盖过“最妙”章的图和句，只存在这台手机上，最多留 ${ALBUM_MAX} 张。</p><ul class="gem-list">${l.map((x, i) => `<li>${stamp(x.card)}<span><small>${x.day.replace(/-/g, '.')}</small><b>「${text(x.line)}」</b><span class="ops">${posterBtn(x, true)}<button class="link" data-act="album-del" data-i="${i}">撕下</button></span></span></li>`).join('')}</ul>` : '<p>还是空的。揭晓后给喜欢的一张盖章，下一轮就能在这里看到。</p>', '<button class="btn main" data-act="menu-close">合上</button>');
      menuBox.scrollTop = 0;
    },
    bonds() {
      if (menuBox.open) menuBox.close();
      const l = bondBook(), md = (d) => d.slice(5).replace('-', '.');
      sheet('默契簿', l.length ? `<p>按称呼记，只存在这台手机上，每对留最近 ${B.GAMES} 局。闭着眼投，大约三次能中一次。</p><ul class="bond-list">${l.map((p, i) => { const x = B.sum(p), g = p.games.slice(0, 5); return `<li><h3>${p.a}和${p.b}</h3><p>${x.n} 局，${x.asked} 次机会对上 ${x.read} 次。${B.verdict(x)}</p><p>${p.b}猜中${p.a} ${x.ab[0]}/${x.ab[1]}，${p.a}猜中${p.b} ${x.ba[0]}/${x.ba[1]}。</p><p class="note">${g.length > 1 ? `最近 ${g.length} 局` : '最近一局'}：${g.map((y, k) => `<span class="ph">${y.day ? md(y.day) + ' ' : ''}对上 ${y.ab[0] + y.ba[0]}/${y.ab[1] + y.ba[1]}${k < g.length - 1 ? '，' : ''}</span>`).join('')}</p><span class="ops">${game ? '' : `<button class="link" data-act="bond-play" data-i="${i}">两人再玩一局</button>`}<button class="link" data-act="bond-del" data-i="${i}">撕掉这页</button></span></li>`; }).join('')}</ul>` : '<p>还是空的。多人同机时填上称呼，玩完一局就会记在这里。</p>', '<button class="btn main" data-act="menu-close">合上</button>');
      menuBox.scrollTop = 0;
    },
    'bond-play'(b) { // 填好两位的称呼，照常走开局表单
      const p = bondBook()[Number(b.dataset.i)]; menuBox.close(); if (!p) return;
      people = 'duo'; try { localStorage.setItem(PARTY, people); localStorage.setItem(NAMES, JSON.stringify([p.a, p.b].concat(names(4).filter((x) => x !== p.a && x !== p.b)).slice(0, 4))); } catch (e) { /* 记不住就自己填 */ }
      render(); acts.start({ dataset: { mode: 'duo' } });
    },
    'bond-del'(b) { // 先问一次，再点才撕
      if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '确定撕？'; return; }
      const l = bondBook(); l.splice(Number(b.dataset.i), 1); putBonds(l); render(); acts.bonds();
    },
    shelf() {
      if (menuBox.open) menuBox.close();
      const l = shelf();
      sheet('书架', l.length ? `<p>写完的同图异梦都在这里，只存在这台手机上，留最近 ${W.SHELF} 本。</p><ul class="book-list">${l.map((x, i) => `<li><button class="spine" data-act="shelf-open" data-i="${i}"><span class="trio">${x.pages.map((p) => stamp(p.card, false)).join('')}</span><span><small>${[x.day.replace(/-/g, '.'), `${writersOf(x)}写的`].filter(Boolean).join('，')}</small><b>「${text(x.pages[0].lines[x.pages[0].gem === undefined ? 0 : x.pages[0].gem])}」</b></span></button></li>`).join('')}</ul>` : '<p>还是空的。写完一本，就会收在这里。</p>', '<button class="btn main" data-act="menu-close">合上</button>');
      menuBox.scrollTop = 0;
    },
    'shelf-open'(b) {
      const i = Number(b.dataset.i), x = shelf()[i]; if (menuBox.open) menuBox.close(); if (!x) { acts.shelf(); return; }
      sheet(`${writersOf(x)}写的一本`, `<p class="note">${x.day.replace(/-/g, '.')}</p><div class="ops"><button class="link" data-act="poster" data-whole="1" data-shelf="${i}">整本做成一张图片</button><button class="link" data-act="shelf-del" data-i="${i}">扔掉这本</button></div>${leaves(x, i)}`, '<button class="btn main" data-act="shelf">放回书架</button>');
      menuBox.scrollTop = 0;
    },
    'shelf-del'(b) { // 先问一次，再点才扔
      if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '确定扔？'; return; }
      const l = shelf(); l.splice(Number(b.dataset.i), 1); putShelf(l); acts.shelf();
    },
    // 画成图片：先开弹层再画，画好了才给保存和分享。系统不支持分享就只给保存
    async poster(b) {
      const { line, day, back, whole, pair } = b.dataset, from = b.dataset.shelf, src = from === undefined ? book : shelf()[from]; if (from !== undefined && !src) { acts.shelf(); return; } // 别的标签页刚扔掉的
      const page = b.dataset.page && src.pages[b.dataset.page], card = page ? page.card : b.dataset.card, names = whole && W.seatsOf(src).map((s) => (s.name === '你' ? '我' : s.name)), keep2 = pair && keepsake(pair === 'caught' ? B.caught(game) : B.apart(game)[pair]);
      const said = (p) => `${D.cardById[p.card].alt}。配文：${p.order.map((i) => D.lineOf(p.lines[i]).text).join('；')}`, leave = from !== undefined ? `<button class="btn ghost" data-act="shelf-open" data-i="${from}">回这一本</button>` : back ? '<button class="btn ghost" data-act="album">回剪贴簿</button>' : '<button class="btn ghost" data-act="menu-close">关闭</button>';
      if (menuBox.open) menuBox.close();
      sheet('做成图片', `<div class="poster${whole ? ' tall' : ''}" id="poster"></div><p id="poster-note" role="status">正在画……</p>`, leave); menuBox.scrollTop = 0;
      const box = $('poster'), note = $('poster-note'), live = () => box.isConnected && menuBox.open;
      let made; try { made = whole ? await D.posterBook(src.pages, names, src.day || today()) : keep2 ? await D.posterPair(keep2, today()) : page ? await D.posterPage(page, from === undefined ? today() : src.day) : await D.poster(card, line, day); } catch (e) { if (live()) note.textContent = '这个浏览器画不出图片，可以截屏留念。'; return; }
      if (!live()) return;
      const img = new Image(); img.alt = whole ? src.pages.map(said).join('。') : keep2 ? `${keep2.title}，${keep2.sub}。${keep2.cards.map((c, i) => `${keep2.caps[i]}：${D.cardById[c].alt}`).join('。')}。配文：${D.lineOf(keep2.line).text}` : page ? said(page) : `${D.cardById[card].alt}。配文：${D.lineOf(line).text}`; img.src = made.src; box.append(img);
      const file = typeof File === 'function' && new File([made.blob], '梦境投稿箱.png', { type: 'image/png' });
      let can = false; try { can = !!(file && navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) { /* 不支持 */ }
      if (posterUrl) URL.revokeObjectURL(posterUrl); posterUrl = URL.createObjectURL(made.blob); posterFile = file;
      $('mn-bar').insertAdjacentHTML('afterbegin', `${can ? '<button class="btn main" data-act="share">分享</button>' : ''}<a class="btn ${can ? 'ghost' : 'main'}" href="${posterUrl}" download="梦境投稿箱.png">保存图片</a>`);
      note.textContent = `${whole || keep2 ? '图上写着各位的称呼。' : ''}点保存没反应时，长按上面的图也能存。`;
    },
    share() { navigator.share({ files: [posterFile] }).catch((e) => { if (e.name !== 'AbortError' && $('poster-note')) $('poster-note').textContent = '没能分享出去，先保存图片再发吧。'; }); },
    'album-del'(b) { // 先问一次，再点才撕
      if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '确定撕？'; return; }
      const l = album(); l.splice(Number(b.dataset.i), 1); putAlbum(l); render(); acts.album();
    },
    gem(b) { if (send('gem', { no: Number(b.dataset.i) })) { if (game.history[game.round - 1].gem !== undefined) D.sound.play('seal'); render(); app.querySelectorAll('.gems .thumb')[b.dataset.i].focus({ preventScroll: true }); } },
    take() { me = turn(); guard(); render(true); },
    menu() {
      sheet(`第 ${game.round} 轮，共 ${game.rounds} 轮`, `${crowd() ? ballotHtml() : ''}<div class="helps">${soundBtn()}${hueBtn()}</div>${RULES}${game.team ? `<p>${TEAM_RULE}</p>` : ''}<p>${levelNote()}</p>${game.week ? `<p>这是每周梦境第 ${K.numberOf(game.week)} 周，大家的牌都一样。</p>` : ''}${game.theme ? `<p>本局多发${D.THEMES[game.theme].about}的图。</p>` : ''}<p>${canSave ? '进度已自动保存，刷新或关掉页面都能接着玩。' : '浏览器不让保存，本局无法续玩。'}${navigator.serviceWorker && navigator.serviceWorker.controller ? '游戏已存到本机，断网也能打开。' : ''}</p>`, '<button class="btn main" data-act="menu-close">继续玩</button><button class="btn ghost" data-act="home">回首页</button>'); menuBox.scrollTop = 0; // 开关放在最前，矮屏不用滚
    },
    'menu-close'() { menuBox.close(); },
    home() {
      menuBox.close(); paused = game;
      if (game.phase === 'over') try { localStorage.removeItem(KEY); } catch (e) { /* 本来就没存上 */ }
      game = null; me = 0; guard(); render(true);
    },
    open(b) { shown = Number(b.dataset.i); preview.dataset.stage = stage(); renderPreview(); preview.showModal(); guard(); },
    pick(b) { // 点一下拟选，再点看大图；自己的图和不能选的时候直接看大图
      const i = Number(b.dataset.i), v = view();
      if (!v.canAct || chosen(v) === i || (v.options && v.options[i].mine)) { acts.open(b); return; }
      choose(v, i); render(); app.querySelectorAll('.card')[i].focus({ preventScroll: true });
    },
    'pv-close'() { preview.close(); },
    'pv-prev'() { step(-1); },
    'pv-next'() { step(1); },
    'pv-go'(b) { shown = Number(b.dataset.i); renderPreview(); $('pv-strip').children[shown].focus({ preventScroll: true }); },
    line(b) {
      const id = b.dataset.line, t = now();
      if (lastSlip.id === id && t - lastSlip.at < GUARD) return; // 双击不会选中又取消
      lastSlip = { id, at: t };
      if (b.getAttribute('aria-pressed') === 'true') { send('clear'); const own = $('pv-own'); if (own && own.value) own.dispatchEvent(new Event('input', { bubbles: true })); /* 取消题库句，就回到自己写的那句 */ } else send('draft', { card: view().hand[shown], line: id });
      markLines();
    },
    clear() { send('clear'); render(); app.querySelector('.card').focus({ preventScroll: true }); },
    ask() {
      let v = view(); if (preview.open && v.phase !== 'compose') { choose(v, shown); v = view(); } // 在大图里确认，选的就是正在看的这张
      const on = chosen(v), c = COPY[v.phase]; if (on < 0) return;
      if (v.phase !== 'compose') { acts.lock(); return; }
      $('cf-title').textContent = c.title;
      $('cf-note').textContent = c.note; $('cf-ok').textContent = c.ok;
      $('cf-art').innerHTML = stamp(pool(v)[on]); $('cf-line').innerHTML = phrase(v.draft.line || v.publicLine);
      confirmBox.showModal(); confirmBox.querySelector('[data-act=cf-close]').focus(); guard();
    },
    'cf-close'() { confirmBox.close(); },
    lock() {
      if (daily) { // 别的标签页可能已经猜过这一封，以先猜的为准
        const kept = dailyRecord(daily.d), r = kept.picks.length < daily.at ? daily.r : kept, had = r.picks.length > daily.at; // 开着过了午夜，别的标签页已记到新的一天时，接着自己手里的记录猜
        daily.r = had ? r : D.daily.choose(daily.d, r, daily.no); daily.no = daily.r.picks[daily.at]; daily.open = true; dailyMem = daily.r;
        try { let other = null; try { other = JSON.parse(localStorage.getItem(DAILY)); } catch (e) { /* 当作没有 */ } if (!(other && D.daily.isDay(other.day) && other.day > daily.d.day)) localStorage.setItem(DAILY, JSON.stringify(daily.r)); } catch (e) { toast('浏览器不让保存，关掉页面后今天的成绩就没了'); }
        if (preview.open) preview.close();
        D.sound.play(daily.no === letterNow().answer ? 'good' : 'plain'); guard(); render(true); return;
      }
      if (!send('lock')) return;
      D.sound.play('send');
      if (confirmBox.open) confirmBox.close(); if (preview.open) preview.close();
      advance(false, true);
    },
    'open-votes'() { advance(true, true); },
    skip() { guard(); play(null); },
    next() { if (now() - shownAt < 600) return; /* 本想点“直接看得分”，按钮刚好换了 */ const h = view().history[game.round - 1]; if (send('next')) { clip(h); me = party() ? null : 0; if (game.phase === 'over') D.sound.play('over'); advance(); } },
    again() { start(game.seed, game.mode, game.names, game.rounds, game.team, game.level, game.theme, !!game.guest); },
    new() { start(randomSeed(), game.mode, game.names, game.rounds, game.team, game.level, game.theme); }
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    if (e.detail) { // 键盘触发的点击 detail 为 0，不受双击限制
      const near = Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < NEAR, at = e.timeStamp;
      if (near && changedAt >= lastTap.at && (at - lastTap.at < GUARD || at < changedAt)) return; // 后一种是换屏前点下、换屏后才轮到处理的
      lastTap = { x: e.clientX, y: e.clientY, at };
    }
    acts[b.dataset.act](b);
  });
  // 记一句：边写边存，不重画页面
  const jot = (e) => { if (e.target.id === 'say' && !e.isComposing) send('say', { text: e.target.value }); };
  app.addEventListener('input', jot); app.addEventListener('compositionend', jot);
  app.addEventListener('keydown', (e) => { if (e.target.id === 'say' && e.key === 'Enter' && !e.isComposing) e.target.blur(); });
  app.addEventListener('toggle', (e) => { if (e.target.isConnected && e.target.matches('.more')) { more = e.target.open; drawWires(false); } }, true);
  // 同图异梦：边写边存草稿；拼音还没选字时不算
  const pen = (e) => { if (e.target.id === 'wr-own' && book && !e.isComposing) { bookSend('draft', { text: e.target.value }); wrReady(); } };
  app.addEventListener('input', pen); app.addEventListener('compositionend', pen);
  app.addEventListener('keydown', (e) => { if (e.target.id === 'wr-own' && e.key === 'Enter' && !e.isComposing) e.target.blur(); });
  // 按住回车不连发
  document.addEventListener('keydown', (e) => { if (e.repeat && e.key === 'Enter') e.preventDefault(); });
  // 自写句边写边存为草稿；拼音还没选字时不算
  const write = (e) => {
    if (e.target.id !== 'pv-own' || e.isComposing) return;
    const t = D.cleanLine(e.target.value), card = view().hand[shown], d = view().draft;
    if (t && X.fits(X.kindOf(game), card, 'w:' + t)) { if (!send('draft', { card, line: 'w:' + t })) { send('clear'); toast('这句本局用过了，换一句'); } } else if (d && d.card === card && d.line.startsWith('w:')) send('clear');
    readOwn(); markLines();
  };
  preview.addEventListener('input', write);
  preview.addEventListener('compositionend', write);
  preview.addEventListener('keydown', (e) => {
    if (e.target.id === 'pv-own') { if (e.key === 'Enter' && !e.isComposing) e.target.blur(); return; }
    if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1);
  });
  // 大图上左右轻扫翻页，竖向滑动不算
  let from = null;
  $('pv-art').addEventListener('touchstart', (e) => { from = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
  $('pv-art').addEventListener('touchcancel', () => { from = null; });
  $('pv-art').addEventListener('touchend', (e) => {
    if (!from) return;
    const dx = e.changedTouches[0].clientX - from.x, dy = e.changedTouches[0].clientY - from.y; from = null;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > 1.5 * Math.abs(dy)) step(dx < 0 ? 1 : -1);
  });
  // 关闭（按钮、Esc、系统返回键）统一从这里回到手牌，草稿保留
  preview.addEventListener('close', () => {
    guard();
    if ((!game && !daily && !lesson) || preview.dataset.stage !== stage()) return; // 已换到下一屏
    if (view().canAct) render();
    const c = app.querySelectorAll('.card')[shown]; if (c) c.focus({ preventScroll: true });
  });
  confirmBox.addEventListener('close', guard);
  menuBox.addEventListener('close', guard);

  // 多人局切到后台就遮屏，回来要重新接手
  const hide = () => { if (party() && me !== null) cover(); else if (book && held && book.mode !== 'solo') { held = false; guard(); render(true); } };
  let homeDay = today(); // 首页隔夜再打开，每日一梦要换成新的一天
  document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); else if (homeDay !== today()) { homeDay = today(); if (!game && !away && !lesson && !daily && !book && !menuBox.open) render(); } });
  addEventListener('pagehide', hide);

  // 只有别的标签页改了存档才会收到
  addEventListener('storage', (e) => {
    if (e.key === BOOK && book) { book = null; held = false; if (menuBox.open) menuBox.close(); guard(); render(true); toast('这一本正在另一个标签页里写'); return; }
    if (e.key !== KEY || away || (game && e.newValue === null)) return;
    if (game) { away = true; game = null; cover(); }
    else if (lesson || daily || book) paused = load();
    else { if (menuBox.open) menuBox.close(); paused = load(); render(); }
  });

  addEventListener('resize', () => { if (act !== 0) drawWires(false); });

  // 离线缓存装不上（隐私模式、非 https）不影响游戏
  if (navigator.serviceWorker) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));

  game = load();
  if (game) { me = party() ? null : 0; advance(); } else render();
})();
