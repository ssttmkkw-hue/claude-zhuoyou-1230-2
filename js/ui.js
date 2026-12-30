/* 界面：只读席位视图，所有改动经裁判 act()。 */
(function () {
  'use strict';
  const D = window.Dream, X = D.engine;
  const $ = (id) => document.getElementById(id);
  const app = $('app'), preview = $('preview'), confirmBox = $('confirm'), menuBox = $('menu');
  const GUARD = 350; // 换屏后的防误触时间（毫秒）：双击的第二下不会落到新界面

  // me：此刻看着屏幕的席位。双人局里没人接手时为 null，只能画交接页或公开页。
  let game = null, paused = null, away = false, me = 0, shown = 0, guardUntil = 0, lastSlip = { id: '', at: 0 };
  const now = () => performance.now();
  const guard = () => { guardUntil = now() + GUARD; };
  const seats = () => X.seatsOf(game && game.mode);
  const isHuman = (i) => seats()[i].kind === 'human';
  const view = () => X.viewFor(game, me === null ? 0 : me);
  // 轮到哪位真人。手里正拿着手机的人优先，少传一次。
  function turn() { const w = X.pending(game).filter(isHuman); return !w.length ? null : w.includes(me) ? me : w[0]; }
  const covered = () => game.mode === 'duo' && me === null && turn() !== null;

  /* 存档：每个有效动作后写一次。写不进去就提示，照常在内存里玩。 */
  const KEY = 'dream-mailbox-1';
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

  const stamp = (id, alt) => `<span class="stamp">${D.drawCard(id, alt)}</span>`;

  // 按标点分组，换行只发生在逗号之后
  const phrase = (id) => D.lineById[id].text.split(/(?<=，)/).map((x) => `<span class="ph">${x}</span>`).join('');

  function send(type, extra) {
    const r = X.act(game, Object.assign({ type, seat: me === null ? 0 : me, gameId: game.gameId, seq: game.seq }, extra));
    game = r.state;
    if (r.ok) save();
    return r.ok;
  }
  // 机器依次暗选，直到只差人的选择。人是出题者时，先让人看清四张图再揭票。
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
  function start(seed, mode) {
    game = X.newGame(seed, 'g' + randomSeed().toString(36), mode); paused = null;
    me = mode === 'duo' ? null : 0;
    if (!canSave) toast('浏览器不让保存，本局无法续玩');
    advance();
  }
  // 一次确认之后：机器行动、存档，再决定下一屏给谁看
  function advance(openVotes) {
    runAI(openVotes); save(); guard();
    if (game.mode === 'duo' && turn() !== me) cover(); else render(true);
  }
  // 先卸掉所有私密内容，再画交接页或公开页
  function unload() {
    me = null; preview.dataset.stage = '';
    for (const d of [confirmBox, preview, menuBox]) if (d.open) d.close();
    for (const id of ['pv-art', 'pv-lines', 'cf-art', 'cf-line', 'pv-title', 'cf-title']) $(id).textContent = '';
  }
  function cover() { unload(); guard(); render(true); }

  const COPY = {
    compose: { pick: '投这一组', title: '寄出这一组吗？', note: '寄出后不能更改。其他人只会看到这句话，看不到图是哪张。', ok: '确认寄出' },
    submit: { pick: '交这张', title: '交出这张图吗？', note: '交出后不能更换。它会和另外三张混在一起。', ok: '确认交图' },
    vote: { pick: '投给这张', title: '', note: '投出后不能改票。', ok: '确认投票' }
  };
  const OUTCOME = {
    some: (h) => `三人里有 ${h.hits} 人猜中`, all: () => '三人全猜中了', none: () => '没有人猜中'
  };
  const seatName = (i) => `${seats()[i].mark} ${seats()[i].name}`;
  const MENU = '<button class="btn ghost menu" data-act="menu">菜单</button>';
  const text = (id) => D.lineById[id].text;
  // 当前能翻看的图：手牌，或混洗后的四张
  const pool = (v) => (v.options && v.phase !== 'compose' ? v.options.map((o) => o.card) : v.hand);
  const chosen = (v) => (!v.draft ? -1 : v.phase === 'vote' ? v.draft.no : v.hand.indexOf(v.draft.card));

  function render(moved) {
    if (away) renderAway();
    else if (!game) renderHome();
    else if (covered()) renderCover();
    else { const v = view(); ({ compose: renderPick, submit: renderPick, vote: renderPick, reveal: renderReveal, over: renderOver })[v.phase](v, moved); }
    if (moved) { window.scrollTo(0, 0); const h = app.querySelector('h1'); h.tabIndex = -1; h.focus({ preventScroll: true }); }
  }
  const tastes = () => seats().map((s, i) => (s.kind === 'ai' ? `${s.name}看重${D.ai.favorite(i)}` : '')).filter(Boolean).join('，');
  const list = (tags) => `「${tags.join('、')}」`;
  // 一次错投的原因，与机器投票用的是同一套算式
  function whyWrong(m) {
    const n = `${m.no + 1} 号`, kind = m.kind && D.ai.NAME[m.kind];
    if (m.why === 'guess') return m.shared.length ? `${n}和这句话都有${list(m.shared)}。` : `${n}和这句话没有共同点。`;
    if (m.why === 'blank') return '哪张都对不上这句话，随手投的。';
    if (m.why === 'tie') return `${n}和答案一样贴题，随手选了一张。`;
    if (m.why === 'more') return `${kind}上，${n}对上了${list(m.shared)}，答案${m.other.length ? `只对上${list(m.other)}` : '一个也没对上'}。`;
    return m.shared.join() === m.other.join() ? `${n}和答案都对上了${list(m.shared)}，但 ${n}的其他${kind}更少，显得更贴题。`
      : `${n}对上了${list(m.shared)}，答案对上了${list(m.other)}，但 ${n}的其他${kind}更少，显得更贴题。`;
  }
  const misses = (h) => seats().map((_, i) => D.ai.explain(h, i, game.mode)).filter(Boolean);
  function rarity(h) {
    const a = h.options.find((o) => o.author === h.speaker);
    return `答案图比图库里 ${Math.round(D.ai.percentile(a.card, h.line) * 100)}% 的图更贴这句话。`;
  }
  const RULES = '<ol><li>出题人用一句话形容自己的图，其他人各交一张也像这句话的图。</li><li>四张混在一起，猜哪张是出题人的。骗到别人一票，加 1 分。</li><li>全猜中或全没猜中，出题人得 0 分。句子要留一点余地。</li></ol>';
  function renderHome() {
    const on = paused && paused.phase !== 'over' ? paused : null;
    app.innerHTML = `<section class="screen home${on ? ' paused' : ''}">
      <div><h1>梦境投稿箱</h1><p class="lead">挑一张梦，配一句话，寄给别人猜。</p></div>
      <div class="fan" aria-hidden="true">${stamp('c31', false)}${stamp('c18', false)}</div>
      <div>${RULES}
      <p class="note" style="margin-top:8px">四席共 ${D.ROUNDS} 轮，每人出题两次。空位由机器补上。${canSave ? '' : '<b class="warn">浏览器不让保存，本局无法续玩。</b>'}</p>
      ${on ? `<div class="bar first"><button class="btn main" data-act="resume">继续${on.mode === 'duo' ? '双人' : '单人'}局第 ${on.round} 轮</button></div>` : ''}
      <div class="bar"><button class="btn ${on ? 'ghost' : 'main'}" data-act="start" data-mode="solo">单人开局</button><button class="btn ghost" data-act="start" data-mode="duo">双人同机</button></div></div></section>`;
  }
  // 交接页：不含句子以外的任何本轮信息，接手的人点了才渲染手牌
  function renderCover() {
    const i = turn(), s = seats()[i], job = { compose: '出题', submit: '交图', vote: '投票' }[game.phase], other = seats().find((x, k) => x.kind === 'human' && k !== i).name;
    app.innerHTML = `<section class="screen cover"><div class="ask"><h1>请把手机交给${s.name}</h1><p class="note">第 ${game.round} 轮，共 ${game.rounds} 轮。轮到${s.name}${job}，${other}先别看屏幕。</p></div>
      <div class="env s${i}" aria-hidden="true"><svg viewBox="0 0 300 200"><rect width="300" height="200" rx="6" fill="#fbf3df"/><path d="M0 194L112 96M300 194L188 96" stroke="#d9c79a" stroke-width="3"/><path d="M2 4L150 120L298 4Z" fill="#efe2c2" stroke="#d9c79a" stroke-width="3" stroke-linejoin="round"/><circle cx="150" cy="112" r="32" fill="#c8402f"/><circle cx="150" cy="112" r="25" fill="none" stroke="#e0705c" stroke-width="2"/></svg><b>${s.name}</b></div>
      <div class="bar">${MENU}<button class="btn main" data-act="take">我是${s.name}，开始${job}</button></div></section>`;
  }
  // 另一个标签页接着玩了：这里停手，免得两边互相覆盖存档
  function renderAway() {
    app.innerHTML = `<section class="screen cover"><div class="ask"><h1>这局正在另一个标签页里玩</h1><p class="note">为免进度互相覆盖，这一页先停下。</p></div>
      <div class="bar" style="margin-top:auto"><button class="btn main" data-act="reclaim">在这里继续</button></div></section>`;
  }
  function seatsHtml(v) {
    const state = (i) => {
      if (i === v.speaker) return '出题';
      if (v.phase === 'compose') return '等待';
      if (v.phase === 'reveal') return '+' + v.history[v.round - 1].rows[i].total;
      const w = v.waiting.includes(i);
      return v.phase === 'submit' ? (w ? '未交' : '已交') : w ? '未投' : '已投';
    };
    return `<ul class="seats" aria-label="座位与总分">${seats().map((s, i) => `<li class="s${i}${i === v.speaker ? ' on' : ''}"><b><i aria-hidden="true">${s.mark}</i> ${s.name}</b><span>${v.scores[i]} 分 ${state(i)}</span></li>`).join('')}</ul>`;
  }

  /* 出题、交图、投票共用一屏：上方提示，中间图卡，底部二次确认 */
  function renderPick(v) {
    const cards = pool(v), on = chosen(v), voting = v.phase === 'vote', who = seats()[v.speaker].name;
    const round = `第 ${v.round} 轮，共 ${v.rounds} 轮`;
    const head = v.phase === 'compose'
      ? `<h1>${game.mode === 'duo' ? `${who}来出题` : '轮到你出题'}，挑一张图</h1><p class="note">${round}。点开挑句子，翻看不耗牌。</p>`
      : `<h1 class="q">「${phrase(v.publicLine)}」</h1><p class="tip">${!voting ? `${who}出的题。交一张最像这句话的图` : v.canAct ? `哪张是${who}的图？` : '四张图已混洗，你出题，本轮不投票'}</p><p class="note">${round}</p>`;
    const label = (id, i) => `${voting ? `${i + 1} 号` : `第 ${i + 1} 张`}：${D.cardById[id].alt}${voting && v.options[i].mine ? '，你交的图' : ''}${i === on ? '，已拟选' : ''}`;
    const tag = (i) => (i === on ? '<span class="tag">✓ 拟选</span>' : voting && v.options[i].mine ? '<span class="tag own">你的图</span>' : '');
    const c = COPY[v.phase];
    const chosenText = on < 0 ? '' : v.phase === 'compose' ? `「${text(v.draft.line)}」` : voting ? `投给 ${on + 1} 号` : `交第 ${on + 1} 张`;
    const idle = voting ? '点开大图细看，再决定投给谁。' : `${tastes()}。`;
    app.innerHTML = `<section class="screen">${seatsHtml(v)}
      <div class="ask">${head}</div>
      <div class="hand n${cards.length}">${cards.map((id, i) => `<button class="card${i === on ? ' picked' : ''}" data-act="open" data-i="${i}" aria-label="${label(id, i)}">${stamp(id, false)}${voting ? `<span class="no">${i + 1}</span>` : ''}${tag(i)}</button>`).join('')}</div>
      <div class="draft" aria-live="polite"><span class="mini" aria-hidden="true">${on >= 0 ? stamp(cards[on], false) : ''}</span>${!v.canAct ? '<p class="note">先猜猜哪张会抢走你的票，再揭晓。</p>' : on >= 0 ? `<p class="q">${chosenText}</p><button class="link" data-act="clear" aria-label="取消拟选">取消</button>` : `<p class="note">${idle}</p>`}</div>
      <div class="bar">${MENU}${v.canAct ? `<button class="btn main" data-act="ask" ${on >= 0 ? '' : 'disabled'}>${on >= 0 ? c.pick : '先点开一张图'}</button>` : '<button class="btn main" data-act="open-votes">揭晓投票</button>'}</div></section>`;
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
  function renderReveal(v, moved) {
    const h = v.history[v.round - 1], last = v.round >= v.rounds;
    const card = (o, i) => {
      const voters = h.votes.map((n, s) => (n === i ? s : -1)).filter((s) => s >= 0), win = o.author === h.speaker;
      return `<button class="card${win ? ' picked' : ''}" data-act="open" data-i="${i}" aria-label="${i + 1} 号，${seats()[o.author].name}的图${win ? '，答案' : ''}，得票：${voters.map((s) => seats()[s].name).join('、') || '无'}">${stamp(o.card, false)}<span class="no" aria-hidden="true">${i + 1}</span><span class="votes">${voters.map((s) => `<i class="s${s}" data-voter="${s}">${seats()[s].mark}</i>`).join('')}</span><span class="tag${win ? '' : ' own'}">${win ? '✓ 答案 ' : ''}${seatName(o.author)}</span></button>`;
    };
    app.innerHTML = `<section class="screen reveal"><div class="ask"><h1>${OUTCOME[h.outcome](h)}</h1><p class="q">「${phrase(h.line)}」</p></div>
      ${seatsHtml(v)}
      <div class="hand wide">${h.options.map(card).join('')}</div>
      ${scoreTable(h)}<p class="note">${RULE[h.outcome]}另外，每骗到一票加 1 分。</p>
      ${misses(h).length ? `<h2>为什么投错</h2><ul class="why">${misses(h).map((m) => `<li><b class="s${m.seat}">${seatName(m.seat)}</b> ${whyWrong(m)}</li>`).join('')}</ul>` : ''}
      <p class="note">${rarity(h)}</p>
      <div class="bar stick">${MENU}<button class="btn main" data-act="next">${last ? '看总分' : '下一轮'}</button></div>
      <svg class="wires" aria-hidden="true"></svg></section>`;
    drawWires(moved);
  }
  // 从座位连到所投的图。上排直接相连，下排从两列之间的空隙走，不压住画面。
  function drawWires(animate) {
    const svg = app.querySelector('.wires'); if (!svg) return;
    const o = app.firstElementChild.getBoundingClientRect(), seats = app.querySelectorAll('.seats li'), cards = [...app.querySelectorAll('.card')];
    const top = cards[0].getBoundingClientRect(), mid = (top.right + cards[1].getBoundingClientRect().left) / 2 - o.x;
    svg.setAttribute('viewBox', `0 0 ${o.width} ${o.height}`);
    svg.innerHTML = [...app.querySelectorAll('[data-voter]')].map((c) => {
      const s = Number(c.dataset.voter), a = seats[s].getBoundingClientRect(), b = c.getBoundingClientRect(), low = cards.indexOf(c.closest('.card')) > 1;
      const x1 = a.x + a.width / 2 - o.x, y1 = a.bottom - o.y, x2 = b.x + b.width / 2 - o.x, y2 = b.y - o.y, lane = mid + (s - 1.5) * 3, yt = top.y - o.y, bend = (cards[2].getBoundingClientRect().y + top.bottom) / 2 - o.y;
      const d = low ? `M${x1} ${y1}C${x1} ${yt} ${lane} ${y1} ${lane} ${yt + 6}V${bend - 6}Q${lane} ${bend} ${x2} ${y2}` : `M${x1} ${y1}C${x1} ${y1 + 16} ${x2} ${y1} ${x2} ${y2}`;
      return `<path class="s${s}${animate ? ' go' : ''}" style="animation-delay:${0.25 + s * 0.35}s" pathLength="1" d="${d}"/>`;
    }).join('');
  }
  function renderOver(v) {
    const top = Math.max(...v.scores), wins = seats().map((_, i) => i).filter((i) => v.scores[i] === top);
    const rank = v.scores.map((n, i) => ({ n, i, place: 1 + v.scores.filter((x) => x > n).length })).sort((a, b) => b.n - a.n || a.i - b.i);
    const title = wins.length > 1 ? `${wins.map((i) => seats()[i].name).join('、')}并列第一` : `${seats()[wins[0]].name}赢了这一局`;
    app.innerHTML = `<section class="screen over"><div class="ask"><h1>${title}</h1></div>
      <ol class="rank">${rank.map((r) => `<li class="s${r.i}${r.n === top ? ' top' : ''}"><span>第 ${r.place} 名</span><b>${seatName(r.i)}</b><strong>${r.n} 分</strong></li>`).join('')}</ol>
      <h2>本局回看</h2>
      ${v.history.map((h) => { const a = h.options.find((o) => o.author === h.speaker); return `<details><summary>${stamp(a.card)}<span><small>第 ${h.round} 轮，${seats()[h.speaker].name}出题，${h.hits} 人猜中</small><b>「${text(h.line)}」</b></span></summary>
        <ul>${h.votes.map((n, s) => (n === null ? '' : `<li>${seatName(s)} 投 ${n + 1} 号，${h.options[n].author === h.speaker ? '猜中' : `是${seats()[h.options[n].author].name}的图。${whyWrong(D.ai.explain(h, s, game.mode))}`}</li>`)).join('')}</ul><p class="note">${rarity(h)}</p>${scoreTable(h)}</details>`; }).join('')}
      <div class="bar stick">${MENU}<button class="btn ghost" data-act="again">同牌重玩</button><button class="btn main" data-act="new">换一局</button></div></section>`;
  }

  /* 大图预览：翻看不改局面。出题时点句子写入草稿，交图和投票时按底部按钮写入 */
  const stage = () => game.gameId + game.round + game.phase;
  function renderPreview() {
    const v = view(), cards = pool(v), id = cards[shown], compose = v.phase === 'compose', numbered = !!v.options;
    const used = v.history.map((h) => h.line);
    preview.classList.toggle('plain', !compose);
    $('pv-title').textContent = numbered ? `${shown + 1} 号，共 ${cards.length} 张` : `第 ${shown + 1} 张，共 ${cards.length} 张`;
    $('pv-art').innerHTML = stamp(id);
    $('pv-lines').innerHTML = compose ? D.linesFor(id).map((l) => `<button class="slip" data-act="line" data-line="${l.id}"${used.includes(l.id) ? ' disabled' : ''}><i aria-hidden="true">✓</i><span>${l.text}</span>${used.includes(l.id) ? '<small>本局用过</small>' : ''}</button>`).join('') : `<p class="pv-q">「${phrase(v.publicLine)}」</p>`;
    if (compose) { $('pv-lines').setAttribute('role', 'group'); $('pv-lines').setAttribute('aria-label', '六句候选，选一句'); } else { $('pv-lines').removeAttribute('role'); $('pv-lines').removeAttribute('aria-label'); }
    $('pv-lines').scrollTop = 0;
    $('pv-back').textContent = numbered ? '返回四张图' : '返回手牌';
    for (const b of preview.querySelectorAll('.icon')) b.disabled = cards.length < 2;
    $('pv-send').hidden = !v.canAct;
    markLines();
  }
  function markLines() {
    const v = view(), d = v.draft, b = $('pv-send');
    if (v.phase === 'compose') {
      const here = d && d.card === v.hand[shown];
      for (const s of $('pv-lines').children) s.setAttribute('aria-pressed', String(!!here && d.line === s.dataset.line));
      b.disabled = !here; b.textContent = here ? COPY.compose.pick : '先选一句';
    } else if (v.canAct) {
      const mine = v.phase === 'vote' && v.options[shown].mine;
      b.disabled = mine; b.textContent = mine ? '这是你的图' : COPY[v.phase].pick;
    }
  }
  function step(n) { const c = pool(view()).length; if (c < 2) return; shown = (shown + n + c) % c; renderPreview(); }

  function sheet(title, body, bar) { $('mn-title').textContent = title; $('mn-body').innerHTML = body; $('mn-bar').innerHTML = bar; menuBox.showModal(); $('mn-bar').querySelector('[data-act=menu-close]').focus(); guard(); }
  const acts = {
    start(b) {
      const mode = b.dataset.mode;
      if (paused && paused.phase !== 'over' && !menuBox.open) {
        sheet(`要放弃第 ${paused.round} 轮吗？`, '<p>开了新局，原来那局就不能再续。</p>', `<button class="btn main" data-act="start" data-mode="${mode}">开新局</button><button class="btn ghost" data-act="menu-close">再想想</button>`);
        return;
      }
      if (menuBox.open) menuBox.close();
      const q = new URLSearchParams(location.search).get('seed'); start(/^\d{1,10}$/.test(q || '') ? Number(q) : randomSeed(), mode);
    },
    resume() { game = paused; paused = null; me = game.mode === 'duo' ? null : 0; advance(); },
    reclaim() {
      away = false; game = load();
      if (!game) { me = 0; guard(); render(true); return; }
      me = game.mode === 'duo' ? null : 0; advance();
    },
    take() { me = turn(); guard(); render(true); },
    menu() {
      sheet(`第 ${game.round} 轮，共 ${game.rounds} 轮`, `${RULES}<p>${tastes()}。</p><p>${canSave ? '进度已自动保存，刷新或关掉页面都能接着玩。' : '浏览器不让保存，本局无法续玩。'}</p>`, '<button class="btn main" data-act="menu-close">继续玩</button><button class="btn ghost" data-act="home">回首页</button>');
    },
    'menu-close'() { menuBox.close(); },
    home() {
      menuBox.close(); paused = game;
      if (game.phase === 'over') try { localStorage.removeItem(KEY); } catch (e) { /* 本来就没存上 */ }
      game = null; me = 0; guard(); render(true);
    },
    open(b) { shown = Number(b.dataset.i); preview.dataset.stage = stage(); renderPreview(); preview.showModal(); guard(); },
    'pv-close'() { preview.close(); },
    'pv-prev'() { step(-1); },
    'pv-next'() { step(1); },
    line(b) {
      const id = b.dataset.line, t = now();
      if (lastSlip.id === id && t - lastSlip.at < GUARD) return; // 双击不会选中又取消
      lastSlip = { id, at: t };
      if (b.getAttribute('aria-pressed') === 'true') send('clear'); else send('draft', { card: view().hand[shown], line: id });
      markLines();
    },
    clear() { send('clear'); render(); app.querySelector('.card').focus({ preventScroll: true }); },
    ask() {
      if (preview.open && game.phase !== 'compose') send('draft', game.phase === 'vote' ? { no: shown } : { card: view().hand[shown] });
      const v = view(), on = chosen(v), c = COPY[v.phase]; if (on < 0) return;
      $('cf-title').textContent = v.phase === 'vote' ? `投给 ${on + 1} 号吗？` : c.title;
      $('cf-note').textContent = c.note; $('cf-ok').textContent = c.ok;
      $('cf-art').innerHTML = stamp(pool(v)[on]); $('cf-line').innerHTML = phrase(v.draft.line || v.publicLine);
      confirmBox.showModal(); confirmBox.querySelector('[data-act=cf-close]').focus(); guard();
    },
    'cf-close'() { confirmBox.close(); },
    lock() {
      if (!send('lock')) return;
      confirmBox.close(); if (preview.open) preview.close();
      advance();
    },
    'open-votes'() { advance(true); },
    next() { if (send('next')) { me = game.mode === 'duo' ? null : 0; advance(); } },
    again() { start(game.seed, game.mode); },
    new() { start(randomSeed(), game.mode); }
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled || now() < guardUntil) return;
    acts[b.dataset.act](b);
  });
  preview.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1);
  });
  // 大图上左右轻扫翻页，竖向滑动不算
  let from = null;
  $('pv-art').addEventListener('touchstart', (e) => { from = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
  $('pv-art').addEventListener('touchcancel', () => { from = null; });
  $('pv-art').addEventListener('touchend', (e) => {
    if (!from || now() < guardUntil) return;
    const dx = e.changedTouches[0].clientX - from.x, dy = e.changedTouches[0].clientY - from.y; from = null;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > 1.5 * Math.abs(dy)) step(dx < 0 ? 1 : -1);
  });
  // 关闭（按钮、Esc、系统返回键）统一从这里回到手牌，草稿保留
  preview.addEventListener('close', () => {
    guard();
    if (!game || preview.dataset.stage !== stage()) return; // 已换到下一屏
    if (view().canAct) render();
    const c = app.querySelectorAll('.card')[shown]; if (c) c.focus({ preventScroll: true });
  });
  confirmBox.addEventListener('close', guard);
  menuBox.addEventListener('close', guard);

  // 双人局切到后台就遮屏，回来要重新接手
  const hide = () => { if (game && game.mode === 'duo' && me !== null) cover(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); });
  addEventListener('pagehide', hide);

  // 只有别的标签页改了存档才会收到
  addEventListener('storage', (e) => {
    if (e.key !== KEY || away || (game && e.newValue === null)) return;
    if (game) { away = true; game = null; cover(); }
    else { if (menuBox.open) menuBox.close(); paused = load(); render(); }
  });

  addEventListener('resize', () => drawWires(false));

  game = load();
  if (game) { me = game.mode === 'duo' ? null : 0; advance(); } else render();
})();
