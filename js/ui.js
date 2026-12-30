/* 界面：只读席位视图，所有改动经裁判 act()。 */
(function () {
  'use strict';
  const D = window.Dream, X = D.engine, ME = 0;
  const $ = (id) => document.getElementById(id);
  const app = $('app'), preview = $('preview'), confirmBox = $('confirm');
  const GUARD = 350; // 换屏后的防误触时间（毫秒）：双击的第二下不会落到新界面

  let game = null, shown = 0, guardUntil = 0, lastSlip = { id: '', at: 0 };
  const now = () => performance.now();
  const guard = () => { guardUntil = now() + GUARD; };
  const view = () => X.viewFor(game, ME);
  const stamp = (id, alt) => `<span class="stamp">${D.drawCard(id, alt)}</span>`;

  // 按标点分组，换行只发生在逗号之后
  const phrase = (id) => D.lineById[id].text.split(/(?<=，)/).map((x) => `<span class="ph">${x}</span>`).join('');

  function send(type, extra) {
    const r = X.act(game, Object.assign({ type, seat: ME, gameId: game.gameId, seq: game.seq }, extra));
    game = r.state;
    return r.ok;
  }
  function randomSeed() {
    const a = new Uint32Array(1);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(a); else a[0] = Date.now();
    return a[0];
  }
  function start(seed) {
    game = X.newGame(seed, 'g' + randomSeed().toString(36));
    guard(); render(true);
  }

  function render(moved) {
    if (!game) renderHome(); else if (game.phase === 'compose') renderCompose(); else renderLocked();
    if (moved) { window.scrollTo(0, 0); const h = app.querySelector('h1'); h.tabIndex = -1; h.focus({ preventScroll: true }); }
  }
  function renderHome() {
    app.innerHTML = `<section class="screen home">
      <div><h1>梦境投稿箱</h1><p class="lead">挑一张梦，配一句话，寄给别人猜。</p></div>
      <div class="fan" aria-hidden="true">${stamp('c01', false)}${stamp('c07', false)}</div>
      <div><ol><li>你有四张图，每张图有六句话可配。</li><li>话太直，人人猜中；太偏，没人猜中。这两种你都不得分。</li><li>最好的一句，只让一部分人看懂。</li></ol>
      <p class="note" style="margin-top:8px">试玩版：目前可练习出题，投票和计分尚未开放。</p>
      <div class="bar"><button class="btn main" data-act="start">开始出题</button></div></div></section>`;
  }
  function seatsHtml(v) {
    return `<ul class="seats" aria-label="座位">${X.SEATS.map((s, i) => `<li class="${i === v.speaker ? 'on' : ''}"><b>${s.mark} ${s.name}</b><span>${i === v.speaker ? (v.phase === 'compose' ? '出题中' : '已寄出') : '余 ' + v.handCounts[i] + ' 图'}</span></li>`).join('')}</ul>`;
  }
  function renderCompose() {
    const v = view(), d = v.draft;
    app.innerHTML = `<section class="screen">${seatsHtml(v)}
      <div class="ask"><h1>轮到你出题，挑一张图</h1><p class="note">点开看大图和句子，看多少张都不会耗牌。</p></div>
      <div class="hand">${v.hand.map((id, i) => { const on = d && d.card === id; return `<button class="card${on ? ' picked' : ''}" data-act="open" data-i="${i}" aria-label="第 ${i + 1} 张：${D.cardById[id].alt}${on ? '，已拟选' : ''}">${stamp(id, false)}${on ? '<span class="tag">✓ 拟选</span>' : ''}</button>`; }).join('')}</div>
      <div class="draft" aria-live="polite">${d ? `<p class="q">「${D.lineById[d.line].text}」</p><button class="link" data-act="clear" aria-label="取消拟选">取消</button>` : '<p class="note">还没有选句子。</p>'}</div>
      <div class="bar"><button class="btn main" data-act="ask" ${d ? '' : 'disabled'}>${d ? '投这一组' : '先点开一张图'}</button></div></section>`;
  }
  function renderLocked() {
    const v = view();
    app.innerHTML = `<section class="screen">${seatsHtml(v)}
      <div class="ask"><h1>已经寄出</h1></div>
      <div class="telegram"><small>大家看到的</small><p>${phrase(v.publicLine)}</p></div>
      <div class="mine">${stamp(v.myCard)}<div><h2>只有你知道是这张</h2><p class="note">手里还剩 ${v.hand.length} 张。</p></div></div>
      <div class="rest"><p class="note">试玩版到这里结束。其余三席交图、投票和计分尚未开放。</p></div>
      <div class="bar"><button class="btn ghost" data-act="again">同一手重选</button><button class="btn main" data-act="new">换一手牌</button></div></section>`;
  }

  /* 大图预览：翻看不改局面，只有点句子才写入草稿 */
  function renderPreview() {
    const v = view(), id = v.hand[shown];
    $('pv-title').textContent = `第 ${shown + 1} 张，共 ${v.hand.length} 张`;
    $('pv-art').innerHTML = stamp(id);
    $('pv-lines').innerHTML = D.linesFor(id).map((l) => `<button class="slip" data-act="line" data-line="${l.id}"><i aria-hidden="true">✓</i><span>${l.text}</span></button>`).join('');
    $('pv-lines').scrollTop = 0;
    markLines();
  }
  function markLines() {
    const v = view(), d = v.draft, here = d && d.card === v.hand[shown];
    for (const b of $('pv-lines').children) b.setAttribute('aria-pressed', String(!!here && d.line === b.dataset.line));
    $('pv-send').disabled = !here;
    $('pv-send').textContent = here ? '投这一组' : '先选一句';
  }
  function step(n) { const c = view().hand.length; shown = (shown + n + c) % c; renderPreview(); }

  const acts = {
    start() { const q = new URLSearchParams(location.search).get('seed'); start(/^\d{1,10}$/.test(q || '') ? Number(q) : randomSeed()); },
    open(b) { shown = Number(b.dataset.i); renderPreview(); preview.showModal(); guard(); },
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
      const d = view().draft; if (!d) return;
      $('cf-art').innerHTML = stamp(d.card); $('cf-line').innerHTML = phrase(d.line);
      confirmBox.showModal(); guard();
    },
    'cf-close'() { confirmBox.close(); },
    lock() {
      if (!send('lock')) return;
      confirmBox.close(); if (preview.open) preview.close();
      guard(); render(true);
    },
    again() { start(game.seed); },
    new() { start(randomSeed()); }
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled || now() < guardUntil) return;
    acts[b.dataset.act](b);
  });
  preview.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1);
  });
  // 关闭（按钮、Esc、系统返回键）统一从这里回到手牌，草稿保留
  preview.addEventListener('close', () => {
    guard();
    if (game.phase !== 'compose') return;
    render();
    const c = app.querySelectorAll('.card')[shown]; if (c) c.focus({ preventScroll: true });
  });
  confirmBox.addEventListener('close', guard);

  render();
})();
