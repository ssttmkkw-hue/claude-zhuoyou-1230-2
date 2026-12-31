// 运行：node tests/browser.test.js [截图目录]，环境变量 VIEW=320 可只跑一档。需要 Node 22+ 与本机 Chrome（可用 CHROME 指定路径），无第三方依赖。
// 起一个本地静态服务器，把仓库挂在 /dream/ 子路径下，用真实触摸事件走完单人和双人整局，含刷新恢复、交接遮屏、重开。
'use strict';
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { spawn } = require('child_process');
const root = path.join(__dirname, '..'), shots = process.argv[2];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let release = (f, b) => b; const lost = []; // release：模拟发布新版；lost：服务器收到的无效请求
  const server = http.createServer((q, s) => {
    let p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    if (!p.startsWith('/dream/')) { s.writeHead(404); return s.end(); }
    p = path.join(root, p.slice(7) || 'index.html');
    if (!p.startsWith(root) || !fs.existsSync(p)) { lost.push(q.url); s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' }); s.end(release(p, fs.readFileSync(p)));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/dream/`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dream-'));
  const chrome = spawn(process.env.CHROME || 'google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', '--user-data-dir=' + dir, 'about:blank'], { stdio: 'ignore' });
  let code = 0;
  try {
    const pf = path.join(dir, 'DevToolsActivePort');
    for (let i = 0; i < 100 && !fs.existsSync(pf); i++) await sleep(100);
    await sleep(200);
    const port = fs.readFileSync(pf, 'utf8').split('\n')[0];
    const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
    const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
    let id = 0, tag = ''; const wait = new Map(), problems = [], requests = [];
    ws.onmessage = (m) => {
      m = JSON.parse(m.data);
      if (m.id) { wait.get(m.id)(m); wait.delete(m.id); return; }
      if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description);
      if (m.method === 'Runtime.consoleAPICalled' || m.method === 'Log.entryAdded') problems.push(JSON.stringify(m.params));
      if (m.method === 'Network.requestWillBeSent') requests.push(m.params.request.url);
    };
    const raw = (method, params = {}) => new Promise((r, j) => { const late = setTimeout(() => j(new Error(tag + ' ' + method + ' 30 秒无响应')), 30000); wait.set(++id, (m) => (clearTimeout(late), m.error ? j(new Error(method + m.error.message)) : r(m.result))); ws.send(JSON.stringify({ id, method, params })); });
    // 刷新和跳转后等新页面画好再往下走，机器忙时固定时间不够；最多等 10 秒，之后交给各项检查自己报错
    const cdp = async (method, params) => {
      if (method !== 'Page.reload' && method !== 'Page.navigate') return raw(method, params);
      await raw('Runtime.evaluate', { expression: 'window.stale=1' }); const r = await raw(method, params);
      for (let i = 0; i < 100; i++) { const x = await raw('Runtime.evaluate', { expression: `!window.stale&&document.readyState==='complete'&&!!document.querySelector('#app h1')`, returnByValue: true }).catch(() => null); if (x && x.result.value) break; await sleep(100); }
      return r;
    };
    const js = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(expression + '\n' + r.exceptionDetails.exception.description); return r.result.value; };
    for (const d of ['Page', 'Runtime', 'Log', 'Network']) await cdp(d + '.enable');

    // 确认按钮两处都有：大图开着用大图里的，没开就用牌面底栏的。交图和投票点图即拟选，不经过大图
    const at = async (s) => { const sel = s === '#pv-send' && !(await open('preview')) ? '.screen [data-act=ask]' : s; return js(`(async()=>{await Promise.all(document.getAnimations().filter(a=>a.animationName==='up').map(a=>a.finished.catch(()=>{})));const e=document.querySelector(${JSON.stringify(sel)});e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`); };
    const touch = async (p) => { await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] }); await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
    const tap = async (sel) => { await touch(await at(sel)); await sleep(400); };
    const twice = async (sel) => { const p = await at(sel); await touch(p); await sleep(60); await touch(p); await sleep(400); };
    const key = async (k, c) => { for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: c, ...(k === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) }); await sleep(400); };
    const open = (d) => js(`document.getElementById('${d}').open`);
    const has = (sel) => js(`!!document.querySelector(${JSON.stringify(sel)})`);
    // 分步揭晓：跳到计分。双击最后一票时第二下不应误跳
    const settle = async () => { assert.equal(await has('[data-act=skip]'), true, '没有分步揭晓，或被双击误跳'); await tap('[data-act=skip]'); assert.equal(await has('[data-act=next]'), true); };
    // 等图片画好：尺寸对、不是空白、下载链接真能取到 PNG
    const painted = async (high = 1350) => {
      for (let i = 0; i < 50 && !(await has('#poster img')); i++) await sleep(100);
      const x = await js(`(async()=>{const i=document.querySelector('#poster img');await i.decode();const c=document.createElement('canvas');c.width=108;c.height=135;const g=c.getContext('2d');g.drawImage(i,0,0,108,135);const d=g.getImageData(15,15,78,78).data,s=new Set();for(let k=0;k<d.length;k+=4)s.add(d[k]>>5<<6|d[k+1]>>5<<3|d[k+2]>>5);
        const b=await(await fetch(document.querySelector('#mn-bar a').href)).blob();return {w:i.naturalWidth,h:i.naturalHeight,colors:s.size,type:b.type,size:b.size,name:document.querySelector('#mn-bar a').download}})()`);
      assert.deepEqual([x.w, x.h, x.type, x.name], [1080, high, 'image/png', '梦境投稿箱.png']); assert(x.colors > 5 && x.size > 20000, JSON.stringify(x));
    };
    const count = (sel) => js(`document.querySelectorAll(${JSON.stringify(sel)}).length`);

    // 可达性：可见按钮 ≥44×44、在视口内（句条可滚动）、无重叠遮挡、无横向溢出
    const audit = async (name, quiet) => {
      const bad = await js(`(()=>{const top=[...document.querySelectorAll('dialog[open]')].pop()||document.getElementById('app');const out=[];
        const page=!top.matches('dialog'),long=page&&document.querySelector('.stick');
        if(page&&!long&&document.documentElement.scrollHeight>innerHeight+1)out.push('纵向滚动 '+document.documentElement.scrollHeight);
        for(const b of top.querySelectorAll('button:not([hidden]),summary')){if(long&&!b.closest('.stick'))b.scrollIntoView({block:'center'});if(b.closest('.pv-strip')&&getComputedStyle(b.closest('.pv-strip')).display==='none')continue;const r=b.getBoundingClientRect(),n=(b.dataset.act||'summary')+':'+b.textContent.trim();
          if(r.width<44||r.height<44)out.push('小热区 '+n+' '+r.width+'x'+r.height);
          if(b.classList.contains('slip'))continue;
          if(r.left<0||r.right>innerWidth||r.top<0||r.bottom>innerHeight)out.push('越界 '+n);
          const h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);if(!b.contains(h))out.push('被遮挡 '+n)}
        if(document.documentElement.scrollWidth>innerWidth)out.push('横向滚动');
        const l=document.getElementById('pv-lines');if(document.getElementById('preview').open&&(l.clientHeight<(l.querySelector('.slip')?100:30)||(!l.querySelector('.slip')&&l.scrollHeight>l.clientHeight+1)))out.push('句条过矮 '+l.clientHeight);
        if(long)scrollTo(0,0);return out})()`);
      assert.equal(bad.join('；'), '', tag + ' ' + name);
      if (shots && !quiet) { fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(path.join(shots, `${tag}-${name}.png`), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64')); }
    };

    const net = (offline) => cdp('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const reload = async () => { await net(false); await cdp('Page.reload'); await sleep(700); await net(true); };
    const fresh = async () => { await net(false); await cdp('Page.navigate', { url: base + '?seed=7' }); await sleep(500); await js('localStorage.clear()'); await cdp('Page.reload'); await sleep(700); await net(true); }; // 载入后断网
    const home = async () => { for (let i = 0; i < 100; i++) { if (await js(`document.readyState==='complete'&&!!document.querySelector('[data-act=rounds]')`)) return; await sleep(100); } throw new Error(tag + ' 首页没有出现'); }; // 机器忙时载入会慢，不按固定时间等
    const page = () => js(`document.getElementById('app').innerText`);
    const labels = () => js(`[...document.querySelectorAll('.card')].map(c=>c.getAttribute('aria-label')).join()`);
    for (const [w, h] of [[320, 568], [390, 844], [430, 932]].filter((v) => !process.env.VIEW || process.env.VIEW === String(v[0]))) {
      tag = w + 'x' + h;
      await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
      await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
      await fresh();
      await audit('home');
      { // 教学：猜一次、出一次题；自己的图不能投；试错可以重选，试对才能开局
        assert.equal(await count('.menu.hot'), 1); await twice('[data-act=lesson]'); assert.equal(await count('.card.picked'), 0, '双击教学不应误选图'); await audit('lesson-vote'); assert.equal(await js(`document.querySelector('[data-act=ls-vote]').disabled`), true);
        await tap('.card[data-i="1"]'); assert.equal(await count('.card.picked'), 0, '自己的图不能投'); await tap('.card[data-i="2"]'); await tap('.card[data-i="0"]'); assert.equal(await count('.card.picked'), 1); await twice('[data-act=ls-vote]');
        assert.match(await page(), /猜中了，就是 1 号/); assert.deepEqual(await js(`[...document.querySelectorAll('.lesson .why b')].map(e=>e.textContent)`), ['你 +4', '阿灯 +3', '小潮 +3', '石头 +0']); await audit('lesson-score'); await tap('[data-act=ls-write]'); await audit('lesson-write');
        for (const [k, t] of [['all', /全猜中/], ['none', /没有人猜中/]]) { await tap(`[data-k=${k}]`); assert.match(await js(`document.querySelector('.verdict').textContent`), t); assert.equal(await js(`document.querySelector('[data-act=ls-play]').disabled`), true); }
        await tap('[data-k=some]'); await audit('lesson-done'); await tap('[data-act=ls-out]'); assert.equal(await count('.menu.hot'), 0, '学过后不再提示');
        await tap('[data-act=lesson]'); await tap('.card[data-i="2"]'); await tap('[data-act=ls-vote]'); assert.deepEqual(await js(`[...document.querySelectorAll('.lesson .why b')].map(e=>e.textContent)`), ['你 +1', '阿灯 +4', '小潮 +3', '石头 +0']); await tap('[data-act=ls-out]');
      }
      { // 每日一梦：看大图、投票、揭晓，三封各刷新一次都不能重猜；猜完看成绩、分享；再进来还是成绩
        const say = () => js(`document.querySelector('h1').textContent`), rec = () => js(`JSON.parse(localStorage.getItem('dream-mailbox-daily'))`), put = (k) => js(`(()=>{const d=new Date(),z=(n)=>String(n).padStart(2,'0'),x=Dream.daily.of(d.getFullYear()+'-'+z(d.getMonth()+1)+'-'+z(d.getDate())).letters[${k}];return {a:x.answer,line:Dream.lineOf(x.line).text}})()`);
        await twice('[data-act=daily]'); assert.equal(await open('preview'), false, '双击入口不应误开图');
        for (let k = 0; k < 3; k++) {
          const x = await put(k), no = k === 1 ? (x.a + 1) % 4 : x.a; assert.equal(await say(), `「${x.line}」`); await audit(`daily-${k}`); assert.equal(await js(`document.querySelector('.bar .main').disabled`), true); assert.equal(await js(`[...document.querySelectorAll('.card')].some(c=>/答案/.test(c.outerHTML))`), false);
          await tap(`.zoom[data-i="${(no + 2) % 4}"]`); assert.equal(await open('preview'), true); if (!k) await audit('daily-big'); await tap('[data-act=pv-close]'); assert.equal(await count('.card.picked'), 0, '看大图不算选'); await tap(`.card[data-i="${(no + 2) % 4}"]`); assert.equal(await open('preview'), false); assert.equal(await count('.card.picked'), 1); if (!k) await audit('daily-picked'); await tap('[data-act=clear]'); assert.equal(await count('.card.picked'), 0); await tap(`.card[data-i="${no}"]`); await twice('#pv-send');
          assert.match(await say(), k === 1 ? /没猜中，答案是/ : /猜中了，就是/); assert.equal((await rec()).picks.length, k + 1); await audit(`daily-open-${k}`); assert.doesNotMatch(await page(), /undefined|NaN|「」/); await tap('.card'); assert.equal(await js(`document.getElementById('pv-send').hidden`), true); await tap('[data-act=pv-close]');
          if (k < 2) { if (k) await tap('[data-act=dl-next]'); else { await reload(); await home(); assert.match(await page(), /还有 2 封没拆/); await tap('[data-act=daily]'); } }
        }
        await tap('[data-act=dl-next]'); assert.match(await say(), /今天猜中 2 封/); await audit('daily-over'); assert.equal(await count('.gem-list li'), 3); assert.deepEqual(await js(`[...document.querySelectorAll('.tally dd')].map(e=>e.textContent)`), ['1 天', '1 天', '2 封']);
        await js(`Object.defineProperty(navigator,'share',{configurable:true,value:(x)=>{window.shared=x.text;return Promise.resolve()}})`); await tap('[data-act=dl-share]'); assert.match(await js('shared'), /第 \d+ 期\n✉️⬜✉️ 三封信猜中 2 封\nhttp/); await js(`delete navigator.share;Object.defineProperty(navigator,'share',{configurable:true,value:undefined});Object.defineProperty(navigator,'clipboard',{configurable:true,value:undefined})`); await tap('[data-act=dl-share]'); await audit('daily-copy'); await tap('[data-act=menu-close]');
        await tap('[data-act=dl-out]'); assert.match(await page(), /今天猜中 2 封/); await tap('[data-act=daily]'); assert.match(await say(), /今天猜中 2 封/); await tap('[data-act=dl-out]'); await audit('home-after');
        // 主题图卡：选上、记住、开局生效，菜单里写明；再改回不限
        await tap('[data-act=theme][data-n=home]'); await reload(); await home(); assert.equal(await js(`document.querySelector('[data-act=theme][aria-pressed=true]').textContent`), '家常'); await tap('[data-mode=solo]'); assert.equal(await js(`JSON.parse(localStorage.getItem('dream-mailbox-1')).theme`), 'home'); assert.equal(await js(`JSON.stringify(JSON.parse(localStorage.getItem('dream-mailbox-1')).hands)===JSON.stringify(Dream.engine.newGame(7,'x','solo',undefined,8,false,'mid','home').hands)`), true);
        await tap('[data-act=menu]'); assert.match(await js(`document.getElementById('menu').innerText`), /本局多发陪伴/); await audit('menu-theme'); await tap('[data-act=home]'); await audit('home-paused'); await tap('[data-act=theme][data-n=""]'); await js(`localStorage.removeItem('dream-mailbox-1')`); await reload(); await home();
      }
      await twice('[data-mode=solo]'); assert.equal(await open('preview'), false, '双击开始不应误开图');
      await audit('hand');
      assert.equal(await js(`document.querySelectorAll('.card').length`), 4);
      const hand = await js(`[...document.querySelectorAll('.card')].map(c=>c.getAttribute('aria-label')).join()`);

      await twice('.card[data-i="1"]'); // 第二下落在大图层，应被忽略
      assert.equal(await open('preview'), true);
      assert.equal(await js(`document.querySelectorAll('.slip').length`), 6);
      assert.equal(await js(`document.querySelectorAll('.slip[aria-pressed=true]').length`), 0, '双击开图不应误选句');
      assert.equal(await js(`document.getElementById('pv-send').disabled`), true);
      assert.match(await js(`document.querySelector('.slip small').textContent`), /^(直白|诗意|俏皮|心情|隐喻)$/); await audit('preview');
      for (let i = 0; i < 9; i++) await touch(await at('[data-act=pv-next]'));
      await sleep(400);
      assert.match(await js(`document.getElementById('pv-title').textContent`), /第 3 张/);
      await twice('.slip:last-child');
      assert.equal(await js(`document.querySelector('.slip:last-child').getAttribute('aria-pressed')`), 'true', '双击句子不应选中又取消');
      await audit('picked');
      // 左右轻扫翻图，竖扫和短扫不翻
      const swipe = async (dx, dy) => { const p = await at('#pv-art'); await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] }); for (const k of [0.5, 1]) await cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x + dx * k, y: p.y + dy * k }] }); await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(100); return (await js(`document.getElementById('pv-title').textContent`)).match(/\d/)[0]; };
      assert.deepEqual([await swipe(-90, 5), await swipe(90, 5), await swipe(20, 0), await swipe(30, 90)], ['4', '3', '3', '3']);
      await tap('.slip:last-child'); assert.equal(await js(`document.getElementById('pv-send').disabled`), true, '再点一次取消');
      { // 单人局自写句：认不出或不沾边都不能投，沾边才行；清空后草稿也撤掉
        const type = async (t) => { await js(`document.getElementById('pv-own').value='';document.getElementById('pv-own').dispatchEvent(new Event('input',{bubbles:true}))`); await tap('#pv-own'); await cdp('Input.insertText', { text: t }); await sleep(80); return [await js(`document.getElementById('pv-send').disabled`), await js(`document.getElementById('pv-read').textContent`)]; };
        const tags = await js(`(()=>{const g=JSON.parse(localStorage.getItem('dream-mailbox-1')),t=Dream.cardById[g.hands[0][2]].tags;return t.obj.concat(t.act,t.mood)})()`), far = ['雪', '猫', '床', '瓶子'].find((x) => !tags.includes(x[0])), near = tags[0];
        let a = await type('星期二'); assert.equal(a[0], true); assert.match(a[1], /一个词也没认出/); a = await type(far); assert.equal(a[0], true); assert.match(a[1], /不沾边/);
        a = await type('一直记着' + near); assert.equal(a[0], false, near); assert.match(a[1], /和图沾边。$/); a = await type(tags.join('').slice(0, 20)); assert.match(a[1], /容易猜中/, tags.join()); a = await type('一直记着' + near); await audit('own-solo'); await tap('[data-act=pv-next]'); await tap('[data-act=pv-prev]'); assert.equal(await js(`document.getElementById('pv-own').value`), '一直记着' + near);
        a = await type(' '); assert.equal(a[0], true);
        a = await type('星期二'); await tap('.slip:nth-of-type(2)'); assert.match(await js(`document.getElementById('pv-read').textContent`), /寄出的是那一句/); assert.equal(await js(`document.getElementById('pv-send').disabled`), false); await audit('own-preset'); await tap('.slip:nth-of-type(2)'); assert.match(await js(`document.getElementById('pv-read').textContent`), /一个词也没认出/); assert.equal(await js(`document.getElementById('pv-send').disabled`), true);
        a = await type(' '); await tap('[data-act=pv-close]'); assert.equal(await count('.card.picked'), 0); await tap('.card[data-i="2"]');
      }
      await tap('.slip:nth-of-type(2)');
      const text = await js(`document.querySelector('.slip:nth-of-type(2) span').textContent`);
      await tap('[data-act=pv-next]'); assert.equal(await js(`document.getElementById('pv-send').disabled`), true, '翻到别的图时不能直接投');
      await key('Escape', 27); assert.equal(await open('preview'), false);
      assert.equal(await js(`document.querySelectorAll('.card.picked').length`), 1);
      assert.equal(await js(`document.querySelector('.draft .q').textContent`), `「${text}」`);
      assert.equal(await js(`document.activeElement.dataset.i`), '3', '焦点回到刚看的牌');
      await audit('drafted');

      await reload(); assert.equal(await labels(), await labels()); assert.equal(await js(`document.querySelector('.draft .q').textContent`), `「${text}」`, '刷新后草稿仍在');
      // 菜单：回首页再续玩，误点开新局有拦截
      await tap('[data-act=menu]'); await audit('menu'); await twice('[data-act=home]'); await audit('home-paused');
      await tap('[data-mode=duo]'); assert.equal(await open('menu'), true); await tap('[data-act=menu-close]');
      await tap('[data-act=resume]'); assert.equal(await count('.card.picked'), 1);
      await tap('[data-act=clear]'); assert.equal(await js(`document.querySelector('[data-act=ask].main').disabled`), true);
      assert.equal(await js(`[...document.querySelectorAll('.card')].map(c=>c.getAttribute('aria-label')).join()`), hand, '取消后手牌不变');
      await tap('.card[data-i="0"]'); await tap('.slip:nth-of-type(1)');
      await twice('#pv-send'); assert.equal(await open('confirm'), true, '双击投稿停在确认层');
      assert.equal(await js(`!!document.querySelector('[data-act=open-votes]')`), false);
      await audit('confirm');
      assert.equal(await js(`document.activeElement.dataset.act`), 'cf-close', '确认层默认停在“再想想”');
      await tap('[data-act=cf-close]'); assert.equal(await open('preview'), true, '再想想回到大图');
      await tap('#pv-send'); await twice('#confirm [data-act=lock]');
      assert.equal(await js(`document.querySelectorAll('dialog[open]').length`), 0);
      assert.equal(await has('[data-act=open-votes]'), true, '双击确认不应误点下一屏');

      // 揭晓前的牌面：去掉编号、替代文本、图形和“你的图”后，四张按钮必须完全一样，页面文字不出现作者
      const sealed = async () => assert.equal(await js(`(()=>{const f=[...document.querySelectorAll('.card')].map(c=>{c=c.cloneNode(true);c.querySelectorAll('svg,.own').forEach(e=>e.remove());c.querySelector('.no').textContent='';c.removeAttribute('data-i');c.removeAttribute('aria-label');return c.outerHTML});return new Set(f).size})()`), 1, '牌面来源泄漏');
      // 从揭晓页文字重新独立算一遍分，与表格逐格核对
      let totals = [0, 0, 0, 0], NAMES = ['你', '阿灯', '小潮', '石头'];
      const checkReveal = async (speaker) => {
        const cards = (await js(`[...document.querySelectorAll('.card')].map(c=>c.getAttribute('aria-label'))`)).map((l) => l.match(/^\d 号，(.+?)的图(，答案)?，得票：(.+)$/));
        const table = await js(`[...document.querySelectorAll('.score tbody tr')].map(r=>[...r.children].map(c=>c.textContent))`);
        const ans = cards.find((c) => c[2]); assert.equal(ans[1], NAMES[speaker]);
        const hits = ans[3] === '无' ? 0 : ans[3].split('、').length;
        NAMES.forEach((name, i) => {
          const own = cards.find((c) => c[1] === name), lure = i === speaker || own[3] === '无' ? 0 : own[3].split('、').length;
          assert(!own[3].split('、').includes(name), '自投');
          const some = hits > 0 && hits < 3, hit = ans[3].split('、').includes(name);
          const base = some ? (i === speaker || hit ? 3 : 0) : i === speaker ? 0 : 2;
          totals[i] += base + lure;
          assert.equal(Number(table[i][1].match(/\d+$/)[0]), base); assert.equal(table[i][3], '+' + (base + lure)); assert.equal(Number(table[i][4]), totals[i]);
        });
        assert.equal(await count('.wires path'), 3);
        // 每个错投的人各有一条说明，编号与得票一致
        const wrong = cards.flatMap((c, i) => (c[2] || c[3] === '无' ? [] : c[3].split('、').map((name) => ({ name, no: i + 1 }))));
        assert.match(await js(`document.querySelector('.others').textContent`), /^「[^」]+」「[^」]+」$/);
        const why = await js(`[...document.querySelectorAll('.why li')].map(e=>e.textContent)`);
        assert.equal(why.length, wrong.length);
        for (const x of wrong) { const t = why.find((y) => y.includes(' ' + x.name)); assert(t && (t.includes(x.no + ' 号') || t.includes('哪张都对不上')), JSON.stringify([x, why])); }
        assert.doesNotMatch(why.join(), /undefined|「」|null/);
        const all = await js(`[...document.querySelectorAll('.why-all')].map(e=>e.textContent).join()`); if (hits === 3) assert.match(all, /^答案对上了「.+」，最像的诱饵 [1-4] 号/); else assert.equal(all, '');
      };
      await sealed(); await audit('watch');
      { const a = await labels(); await reload(); assert.equal(await labels(), a, '刷新后牌面顺序不变'); assert.equal(await has('[data-act=open-votes]'), true, '刷新不会替人揭票'); }
      await tap('.card[data-i="2"]'); assert.equal(await js(`getComputedStyle(document.getElementById('pv-send')).display`), 'none', '出题人不能投票'); await tap('[data-act=pv-close]');
      await twice('[data-act=open-votes]'); assert.equal(await open('preview'), false);
      { // 完整看一遍分步揭晓：亮票时页面里没有作者和答案，总分不变；翻答案；计分
        const state = () => js(`({skip:!!document.querySelector('[data-act=skip]'),next:!!document.querySelector('[data-act=next]'),h:document.querySelector('h1').textContent,tags:document.querySelectorAll('.card .tag').length,html:document.getElementById('app').innerHTML,y:[...document.querySelectorAll('.card')].map(c=>c.offsetTop).join(),focus:document.activeElement.tagName})`);
        const until = async (f) => { for (let i = 0; i < 80; i++) { const x = await state(); if (f(x)) return x; await sleep(50); } throw new Error(tag + ' 揭晓没有走到下一步'); };
        const a = await state(); assert.equal(a.h, '票投完了'); assert.equal(a.tags, 0); assert.doesNotMatch(a.html, /答案|class="score"/); assert.equal((a.html.match(/0 分 /g) || []).length, 4); await audit('act-votes');
        const b = await until((x) => x.tags); assert.match(b.h, /^答案是 [1-4] 号$/); assert.equal(b.next, false); assert.equal(b.y, a.y, '翻答案时图跳动'); await audit('act-answer');
        const c = await until((x) => x.next); assert.equal(c.y, a.y, '计分时图跳动'); assert.notEqual(c.focus, 'BODY', '焦点丢失');
        await touch(await at('[data-act=next]')); await sleep(100); assert.equal(await has('.score'), true, '想点“直接看得分”却跳过了整页'); await sleep(700);
      }
      await audit('reveal-1'); await checkReveal(0);
      { // 先看分数和谁骗到谁；明细默认收着，展开后下一轮仍展开；记一句可清空，盖章重画后还在
        assert.equal(await count('.more[open]'), 0); assert.equal(await count('.seats strong'), 4); const lure = await js(`JSON.parse(localStorage.getItem('dream-mailbox-1')).history[0].rows.reduce((n,r)=>n+r.lure,0)`); assert.equal(await js(`[...document.querySelectorAll('.fooled strong')].reduce((n,e)=>n+Number(e.textContent),0)`), lure);
        await tap('.more summary'); assert.equal(await count('.more[open]'), 1); assert(await js(`(()=>{const s=document.querySelector('.wires'),r=s.getBoundingClientRect();return Math.abs(s.viewBox.baseVal.height-r.height)<2})()`), '展开后连线错位'); await tap('#say'); await cdp('Input.insertText', { text: '像<b>外婆家' }); await sleep(80); await tap('.gems [data-i="3"]'); await tap('.gems [data-i="3"]'); assert.equal(await js(`document.getElementById('say').value`), '像<b>外婆家'); assert.equal(await count('.more[open]'), 1); await audit('reveal-open');
      }
      if (shots) { await js(`scrollTo(0,1e5)`); fs.writeFileSync(path.join(shots, tag + '-reveal-end.png'), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64')); }

      const quick = async (...sels) => { for (const s of sels) await touch(await at(s)); await sleep(400); }; // 不等 350 毫秒，连续点不同按钮
      const enter = async (sel) => { await js(`document.querySelector(${JSON.stringify(sel)}).focus()`); await key('Enter', 13); };
      for (let r = 2; r <= 8; r++) {
        await twice('[data-act=next]'); assert.equal(await open('preview'), false, '双击下一轮不应误开图');
        assert.equal(await count('.card'), 4, '补满四张');
        if (r === 5) { // 第二次轮到自己出题
          // 用过的句子只能看不能选
          const used = await js(`JSON.parse(localStorage.getItem('dream-mailbox-1')).history.map(h=>Dream.lineById[h.line].text)`); await tap('.card');
          for (let i = 0; i < 4; i++) { assert(await js(`[...document.querySelectorAll('.slip')].every(e=>e.disabled===${JSON.stringify(used)}.includes(e.querySelector('span').textContent))`)); await tap('[data-act=pv-next]'); }
          { // 这次用自写句走完一轮
            const word = await js(`(()=>{const g=JSON.parse(localStorage.getItem('dream-mailbox-1'));return Dream.cardById[g.hands[0][0]].tags.obj[0]})()`); await tap('#pv-own'); await cdp('Input.insertText', { text: '它还记得' + word }); await sleep(80); await quick('#pv-send', '#confirm [data-act=lock]'); assert((await page()).includes('它还记得' + word));
          } await sealed();
          await tap('[data-act=open-votes]'); await settle(); await checkReveal(0); continue;
        }
        assert.equal((await js(`document.querySelector('.seats').textContent`)).match(/已交/g).length, 2, '机器已先暗交');
        await audit('submit-' + r);
        if (r === 6) { await quick('.card[data-i="0"]', '#pv-send'); assert.equal(await open('preview'), false, '快速点击丢失'); await sealed(); const o = await js(`[...document.querySelectorAll('.card')].findIndex(c=>c.querySelector('.own'))`); await quick(`.card[data-i="${(o + 1) % 4}"]`, '#pv-send'); await settle(); await checkReveal(1); continue; }
        const go = w === 320 && r === 3 ? enter : tap; // 窄屏第 3 轮全程键盘
        await go('.zoom'); await audit('submit-big-' + r); // 从大图里直接确认也行
        if (r === 2) { // 看大图不算选；点图拟选，再看别的大图也不会改掉；双击就是看大图；可取消再改选
          await tap('[data-act=pv-close]'); assert.equal(await count('.card.picked'), 0); await tap('.card[data-i="0"]'); assert.equal(await open('preview'), false); await tap('.zoom[data-i="3"]'); await tap('[data-act=pv-close]'); assert.equal(await js(`document.querySelector('.card.picked').dataset.i`), '0'); await audit('submit-draft');
          await twice('.card[data-i="2"]'); assert.equal(await open('preview'), true, '双击看大图'); assert.match(await js(`document.getElementById('pv-title').textContent`), /第 3 张/); await tap('[data-act=pv-close]'); assert.equal(await js(`document.querySelector('.card.picked').dataset.i`), '2');
          await tap('[data-act=clear]'); assert.equal(await count('.card.picked'), 0); assert.equal(await count('.card'), 4);
          await tap('.card[data-i="1"]'); await twice('.screen [data-act=ask]');
        } else await go('#pv-send');
        assert.equal(await count('dialog[open]'), 0);
        assert.equal(await count('.card'), 4); await sealed(); assert.equal((await js(`document.querySelector('.seats').textContent`)).match(/已投/g).length, 2); await audit('vote-' + r);
        const own = await js(`[...document.querySelectorAll('.card')].findIndex(c=>c.querySelector('.own'))`);
        await go(`.card[data-i="${own}"]`); assert.equal(await open('preview'), true, '点自己的图只看大图'); assert.equal(await js(`document.getElementById('pv-send').disabled`), true, '不能自投');
        if (h >= 640) { // 对照条：点小图切大图，来回后仍停在要投的那张
          assert.equal(await count('#pv-strip .thumb'), 4); await tap(`.thumb[data-i="${(own + 2) % 4}"]`); assert.match(await js(`document.getElementById('pv-title').textContent`), new RegExp(`^${(own + 2) % 4 + 1} 号`));
          assert.equal(await js(`document.querySelector('.thumb[aria-current]').dataset.i`), String((own + 2) % 4)); await tap(`.thumb[data-i="${own}"]`); assert.equal(await js(`document.getElementById('pv-send').disabled`), true);
        }
        await go('[data-act=pv-next]'); await audit('vote-big-' + r);
        const pick = (own + 1) % 4 + 1;
        assert.equal(await js(`document.getElementById('pv-send').textContent`), `确认投给 ${pick} 号`);
        if (go === tap) await twice('#pv-send'); else await go('#pv-send');
        await settle(); await audit('reveal-' + r); await checkReveal((r - 1) % 4);
        if (r === 3) { const all = () => js(`document.getElementById('app').textContent`), a = await all(); await reload(); assert.equal(await all(), a, '揭晓后刷新不重复计分'); }
        assert.match(await js(`document.querySelectorAll('.card')[${pick - 1}].getAttribute('aria-label')`), /得票：你/);
      }
      await tap('.gems [data-i="1"]'); await tap('.gems [data-i="0"]'); assert.equal(await count('.gems [aria-pressed=true]'), 1);
      await twice('[data-act=next]'); assert.equal(await count('details'), 8); assert.equal(await count('.gem-list:not(.moments) li'), 1); assert.equal(await js(`document.querySelector('.said').textContent`), '像<b>外婆家'); assert.match(await js(`document.querySelector('.bond').textContent`), /最合拍|都没对上/); assert.equal(await count('.bond + ul li'), 3);
      { const a = await page(); await reload(); assert.equal(await page(), a, '总分页可刷新回看'); }
      assert.deepEqual((await js(`[...document.querySelectorAll('.rank strong')].map(e=>parseInt(e.textContent))`)), totals.slice().sort((a, b) => b - a));
      { // 盖过章的能从总分页直接做成图片
        await tap('[data-act=poster]'); await painted(); await audit('poster'); assert.equal(await count('#mn-bar [data-act=share]'), 0); assert.equal(await count('#mn-bar [data-act=menu-close]'), 1); await tap('#mn-bar [data-act=menu-close]');
      }
      await tap('summary'); assert.equal(await count('details[open]'), 1, '回看被底部按钮栏挡住'); await audit('over');
      { // 剪贴簿：盖章的跨局留下，坏条目略过，撕下要点两次
        await tap('[data-act=menu]'); await tap('[data-act=home]'); await audit('home-album'); await tap('[data-act=album]'); assert.equal(await count('#mn-body .gem-list li'), 1); await tap('[data-act=menu-close]');
        await js(`(()=>{const k='dream-mailbox-album',l=JSON.parse(localStorage.getItem(k));localStorage.setItem(k,JSON.stringify(l.concat([null,{card:'zz',line:'s02'},{card:'c01',line:'s16',day:'<b>'},{card:'c02',line:'w:<b>&的月亮',day:'2026-12-01'}],Array(9).fill({card:'c05',line:'s08'}))))})()`);
        await tap('[data-act=album]'); assert.equal(await count('#mn-body .gem-list li'), 12); assert.match(await js(`document.getElementById('mn-body').textContent`), /「<b>&的月亮」/); assert.equal(await js(`document.getElementById('menu').scrollTop`), 0);
        if (shots) fs.writeFileSync(path.join(shots, tag + '-album.png'), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64'));
        { // 做成图片：自写句原样画上；支持分享时多一个按钮，取消分享不报错；画到一半关掉、画不出来都不卡住
          await tap('.gem-list li:nth-child(3) [data-act=poster]'); await painted(); assert.match(await js(`document.querySelector('#poster img').alt`), /配文：<b>&的月亮$/); if (shots && h === 844) fs.writeFileSync(path.join(shots, 'poster.png'), Buffer.from((await js(`document.querySelector('#poster img').src`)).split(',')[1], 'base64'));
          await tap('#mn-bar [data-act=album]'); assert.equal(await count('#mn-body .gem-list li'), 12);
          await js(`navigator.canShare=(x)=>x.files[0].type==='image/png';navigator.share=(x)=>{window.sent=x.files[0].size;return Promise.reject(Object.assign(new Error(),{name:window.fail||'AbortError'}))}`);
          await tap('.gem-list [data-act=poster]'); await painted(); await audit('share'); await tap('[data-act=share]'); assert(await js('window.sent') > 20000); assert.match(await js(`document.getElementById('poster-note').textContent`), /长按/);
          await js(`window.fail='NotAllowedError'`); await tap('[data-act=share]'); assert.match(await js(`document.getElementById('poster-note').textContent`), /没能分享/); await tap('#mn-bar [data-act=album]');
          await js(`delete navigator.canShare;delete navigator.share;delete window.sent;delete window.fail;window.real=Dream.poster;Dream.poster=(...a)=>new Promise(r=>setTimeout(()=>r(window.real(...a)),900))`);
          await tap('.gem-list [data-act=poster]'); await tap('#mn-bar [data-act=album]'); await sleep(1000); assert.equal(await count('#menu img, #menu a'), 0); assert.equal(await count('#mn-body .gem-list li'), 12);
          await js(`Dream.poster=()=>Promise.reject(new Error('x'))`); await tap('.gem-list [data-act=poster]'); assert.match(await js(`document.getElementById('poster-note').textContent`), /截屏/); await tap('#mn-bar [data-act=album]'); await js(`Dream.poster=window.real;delete window.real`);
        }
        await tap('[data-act=album-del]'); assert.equal(await count('#mn-body .gem-list li'), 12); await tap('[data-act=album-del]'); assert.equal(await count('#mn-body .gem-list li'), 11); await tap('[data-act=menu-close]');
        await tap('[data-mode=solo]'); assert.equal(await labels(), hand, '同种子重开');
      }
      assert.equal(await js(`[...document.querySelectorAll('.card')].map(c=>c.getAttribute('aria-label')).join()`), hand, '同牌重玩');
      assert.match(await js(`document.querySelector('.seats').textContent`), /0 分.*0 分.*0 分.*0 分/, '重开清零');

      // 双人同机：甲、乙坐一三席。每次交接都先看到遮屏，遮屏时页面里没有任何图和私密文字
      await fresh(); await tap('[data-mode=duo]'); await audit('names'); await js(`document.getElementById('name-0').value='';document.getElementById('name-1').value='乙'`); await twice('#mn-bar [data-act=start]'); totals = [0, 0, 0, 0]; NAMES = ['甲', '阿灯', '乙', '石头'];
      const cover = async (who, job) => {
        assert.equal(await js(`document.querySelector('h1').textContent`), '请把手机交给' + who); assert((await page()).includes(`我是${who}，开始${job}`));
        assert.deepEqual(await js(`[...document.querySelectorAll('dialog[open],.card,.stamp')].map(e=>e.id||e.className)`), [], '遮屏时还开着弹层或留着图');
        assert.equal(await js(`document.querySelectorAll('dialog[open],.card,.stamp').length+document.getElementById('pv-art').innerHTML.length+document.getElementById('pv-lines').innerHTML.length+document.getElementById('pv-strip').innerHTML.length+document.getElementById('cf-art').innerHTML.length+document.getElementById('cf-line').innerHTML.length`), 0, '遮屏残留私密内容');
        assert.doesNotMatch(await js(`document.getElementById('app').innerHTML`), /「|aria-label="[^"]*张：/);
      };
      const take = async () => { // 接手后，座位栏高亮的就是接手的人；交图和投票时提示语点名
        const who = (await js(`document.querySelector('h1').textContent`)).slice(6); await twice('[data-act=take]'); assert((await js(`document.querySelector('.seats .me').textContent`)).includes(who));
        const tip = await js(`(document.querySelector('.tip')||{}).textContent||''`); if (tip) { assert(tip.startsWith(who + '，')); assert(await js(`document.querySelector('.tip').getBoundingClientRect().height`) > 0, '小屏也要看得到'); }
      };
      const play = async (sel) => { await tap(sel); await twice('#pv-send'); };
      const OWN = '月亮<b>&等外婆回家', hands = {}, voteOther = async () => { await sealed(); const o = await js(`[...document.querySelectorAll('.card')].findIndex(c=>c.querySelector('.own'))`); await play(`.card[data-i="${(o + 1) % 4}"]`); };
      const last = w === 320 ? 8 : 2;
      for (let r = 1; r <= last; r++) {
        const sp = (r - 1) % 4;
        if (r === 1) {
          await cover('甲', '出题'); await audit('duo-cover'); await reload(); await cover('甲', '出题'); await take(); assert.equal(await open('preview'), false, '双击接手不应误开图');
          hands.a = await labels(); await audit('duo-hand');
          await tap('.card'); assert.equal(await js(`document.getElementById('pv-send').textContent`), '先写或选一句'); await tap('#pv-own'); await cdp('Input.insertText', { text: OWN }); await sleep(100); await audit('own');
          assert.equal(await js(`document.getElementById('pv-send').disabled`), false); await js(`Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))`); await sleep(400);
          await cover('甲', '出题'); await js(`delete document.hidden`); await take(); assert.equal(await js(`document.querySelector('.draft .q').textContent`), `「${OWN}」`, '遮屏后自写句仍在，特殊字符按原样显示');
          await tap('[data-act=ask]'); await twice('#confirm [data-act=lock]');
          await cover('乙', '交图'); await take(); hands.b = await labels(); await audit('duo-submit'); assert(!hands.b.split(',').some((x) => hands.a.includes(x.slice(6)) && x.length > 12), '乙看到了甲的牌');
          await play('.card'); assert.equal(await count('.card'), 4); await voteOther(); // 同一人接着投票，不必再传
        } else if (sp === 0 || sp === 2) {
          const [x, y] = sp ? ['乙', '甲'] : ['甲', '乙'];
          await cover(x, '出题'); await take(); await tap('.card'); await tap('.slip:not(:disabled)'); await tap('#pv-send'); await twice('#confirm [data-act=lock]');
          await cover(y, '交图'); await take(); await play('.card'); await voteOther();
        } else {
          const [x, y] = sp === 1 ? ['乙', '甲'] : ['甲', '乙']; // 从出题人的下一位传起，投票倒着传，最后停在下一轮出题人手里
          await cover(x, '交图'); await take(); await play('.card');
          await cover(y, '交图'); await take(); await play('.card');
          if (r === 2) { await reload(); await cover('甲', '投票'); await take(); await voteOther(); await cover('乙', '投票'); await take(); await voteOther(); }
          else { await voteOther(); await cover(x, '投票'); await take(); await voteOther(); }
        }
        if (r === 1) { await sleep(3900); assert.equal(await has('[data-act=skip]'), false, '双人局的揭晓也要自己走完'); await sleep(300); } else await settle();
        await checkReveal(sp); if (r < 3) {
          if (r === 1) assert.match(await js(`document.querySelector('.more').textContent`), /机器从这句话里认出了「月、楼、等、归、怀念、童年、安家」/); assert.equal(await count('.gems .thumb'), 4);
          await tap('.gems [data-i="1"]'); await tap('.gems [data-i="2"]'); assert.equal(await count('.gems [aria-pressed=true]'), 1); await audit('duo-reveal-' + r);
          if (shots) { await js(`document.querySelector('.gems').scrollIntoView({block:'center'})`); fs.writeFileSync(path.join(shots, tag + '-talk.png'), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64')); }
        }
        await twice('[data-act=next]');
      }
      if (last === 8) { assert.equal(await count('details'), 8); assert.equal(await count('.gem-list:not(.moments) li'), 2); await audit('duo-over'); assert.match(await js(`document.querySelector('.bond').textContent`), /^4 次机会/); assert.equal(await count('.bond + ul li'), 1); await tap('[data-act=again]'); await cover('甲', '出题'); await take(); assert.equal(await labels(), hands.a); }

      if (w === 320) { // 存储不可用：提示，但仍能玩
        const { identifier } = await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(window,'localStorage',{get(){throw new Error('off')}})` });
        await net(false); await cdp('Page.navigate', { url: base + '?seed=7' }); await sleep(700); await audit('home-nosave'); assert.match(await page(), /本局无法续玩/);
        await tap('[data-mode=solo]'); assert.match(await js(`document.getElementById('toast').textContent`), /本局无法续玩/); assert.equal(await count('.card'), 4);
        await tap('.card'); await tap('.slip:not(:disabled)'); await tap('#pv-send'); await tap('#confirm [data-act=lock]'); assert.equal(await has('[data-act=open-votes]'), true);
        await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier });
        // 存档损坏：丢弃并回到首页
        await cdp('Page.navigate', { url: base }); await sleep(500); await js(`localStorage.setItem('dream-mailbox-1','{"gameId":"x"}')`); await cdp('Page.reload'); await sleep(700);
        assert.equal(await count('[data-mode]'), 2); assert.equal(await js(`localStorage.getItem('dream-mailbox-1')`), null);
      }
      console.log('✓ ' + tag);
    }
    // 以下各项与视口关系不大，只跑一遍
    const KEY = 'dream-mailbox-1', size = (w, h) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
    const put = async (g) => { await js(`localStorage.setItem('${KEY}',${JSON.stringify(JSON.stringify(g))})`); await cdp('Page.reload'); await sleep(600); };
    await net(false); await size(390, 844); await cdp('Page.navigate', { url: base }); await sleep(500);
    { // 作者泄漏：牌面不变，只对调说书人与另一席的作者身份。投票人看到的整页 HTML、四张大图、确认层必须逐字相同
      tag = 'leak'; for (const f of ['data', 'engine', 'ai']) require('../js/' + f + '.js');
      const D = globalThis.Dream, E = D.engine; let pairs = 0;
      const seen = async () => {
        const out = [await js(`document.body.innerHTML+JSON.stringify(Object.keys(window))+document.title`)];
        for (let i = 0; i < 4; i++) { await tap(`.zoom[data-i="${i}"]`); out.push(await js(`document.getElementById('preview').outerHTML`)); await tap('[data-act=pv-close]'); }
        return out.concat(await js(`document.body.innerHTML`));
      };
      for (let s = 1; pairs < 6; s++) {
        let g = E.newGame(s, 'leak'); while (g.phase !== 'vote' || g.speaker === 0) g = g.phase === 'reveal' ? E.act(g, { type: 'next', seat: 0, gameId: g.gameId, seq: g.seq }).state : D.ai.step(g, E.pending(g)[0]);
        const x = g.speaker, y = [1, 2, 3].find((i) => i !== x && D.lineById[g.line].cards.includes(g.subs[i])); if (!y) continue;
        const sw = (i) => (i === x ? y : i === y ? x : i), h = { ...g, order: g.order.map(sw), subs: g.subs.map((_, i) => g.subs[sw(i)]) };
        assert(E.restore(h)); await put(g); const a = await seen(); await put(h); assert.equal(await count('.card'), 4); assert.deepEqual(await seen(), a, '作者身份影响了画面，种子 ' + s); pairs++;
      }
      console.log('✓ 作者泄漏：6 组对调，整页与大图逐字相同');
    }
    { // 纪念卡：想到两处的每一对都能做；双人局从没想到两处时改用接住的一句；合作、三人、单人局也有
      const D = globalThis.Dream, E = D.engine; require('../js/bonds.js');
      const over = (mode, want, names) => { for (let s = 1; ; s++) { let g = E.newGame(s, 'card' + s, mode, names, 4); while (g.phase !== 'over') g = g.phase === 'reveal' ? E.act(g, { type: 'next', seat: 0, gameId: g.gameId, seq: g.seq }).state : D.ai.step(g, E.pending(g)[0]); if (want(g)) return g; } };
      for (const [name, w, h, g, title] of [['two', 320, 568, over('duo', (g) => D.bonds.apart(g).length === 2, ['外婆家的', '一二三四']), /外婆家的和一二三四|一二三四和外婆家的/], ['caught', 390, 844, over('duo', (g) => !D.bonds.apart(g).length && D.bonds.caught(g)), /接住了/], ['solo', 390, 844, over('solo', (g) => D.bonds.apart(g).length > 0), /我和/], ['quad', 1363, 768, over('quad', (g) => D.bonds.apart(g).length > 0), /和/]]) {
        tag = 'card-' + name; await size(w, h); await net(false); await put(g); assert.equal(await count('[data-pair]'), Math.max(1, D.bonds.apart(g).length)); await audit('over'); await js(`document.querySelector('[data-pair]').scrollIntoView({block:'center'})`); await tap('[data-pair]'); await painted(); await audit('poster');
        assert.match(await js(`document.querySelector('#poster img').alt`), title); assert.match(await js(`document.getElementById('poster-note').textContent`), /称呼/); if (shots) fs.writeFileSync(path.join(shots, tag + '-made.png'), Buffer.from((await js(`document.querySelector('#poster img').src`)).split(',')[1], 'base64')); await tap('#menu [data-act=menu-close]');
      }
      await size(390, 844); console.log('✓ 纪念卡');
    }
    { // 同图异梦：单人一本三张、三人一本；换图、写草稿、切后台遮屏、刷新续写、揭开、盖章、整页做成图片；写的人看不到别人写的
      const W = 'dream-mailbox-write', rec = () => js(`JSON.parse(localStorage.getItem('${W}'))`), type = async (t) => { await js(`document.getElementById('wr-own').value='';document.getElementById('wr-own').dispatchEvent(new Event('input',{bubbles:true}))`); await tap('#wr-own'); await cdp('Input.insertText', { text: t }); await sleep(80); }, off = (s) => js(`document.querySelector('[data-act=${s}]').disabled`);
      for (const [w, h] of [[320, 568], [390, 844], [1363, 768]]) {
        tag = `write-${w}`; await size(w, h); await fresh(); await home(); await twice('[data-act=write]'); assert.equal(await open('menu'), true); await audit('setup'); await tap('[data-act=wr-start]');
        const first = (await rec()).at; assert.equal(await off('wr-write'), true); await audit('blank'); await tap('[data-act=wr-swap]'); assert.equal((await rec()).at, first + 1); const old = await js(`document.getElementById('wr-hint').textContent`); await tap('[data-act=wr-hint]'); assert.notEqual(await js(`document.getElementById('wr-hint').textContent`), old);
        await type('外婆把<b>月亮&借给了我'); assert.equal(await off('wr-write'), false); await audit('typed'); await reload(); await home(); assert.match(await page(), /写到第 1 张/); await tap('[data-act=write]'); await audit('resume'); await tap('[data-act=wr-resume]'); assert.equal(await js(`document.getElementById('wr-own').value`), '外婆把<b>月亮&借给了我');
        for (let i = 1; i <= 3; i++) {
          if (i > 1) await type(i === 2 ? '一二三四五六七八九十一二三四五六七八九十' : '好'); await twice('[data-act=wr-write]'); assert.equal((await rec()).phase, 'guess', '双击不应直接揭开'); assert.deepEqual([await count('.read p.slip'), await count('[data-act=wr-guess]')], [1, 3]);
          { const names = () => js(`[...document.querySelectorAll('[data-act=wr-guess] small')].map(e=>e.textContent)`), at = (k) => `[data-act=wr-guess][data-i="${k}"]`; assert.deepEqual(await names(), Array(3).fill('谁写的？'), '揭开前不写作者');
            if (i < 3) { for (let k = 0; k < (i === 1 ? 1 : 2); k++) await tap(at(1)); await tap(at(2)); if (i === 2) await tap(at(3)); assert.equal(new Set((await names()).filter((x) => x !== '谁写的？')).size, i === 1 ? 2 : 3, '一个名字只用一次'); } } await audit(`guess-${i}`);
          await twice('[data-act=wr-open]'); assert.equal((await rec()).phase, 'open'); assert.deepEqual((await js(`[...document.querySelectorAll('.slip small')].map(e=>e.textContent.slice(2).split('，')[0])`)).sort(), ['你', '小潮', '石头', '阿灯'].sort()); assert.equal((await page()).includes('undefined'), false); { const g = await js(`[...document.querySelectorAll('.slip small')].map(e=>e.textContent)`), hit = g.filter((x) => /猜对/.test(x)).length; assert.equal(g.filter((x) => /猜/.test(x)).length, [0, 2, 3, 0][i]); if (i < 3) assert.match(await page(), hit === 3 ? /三句全认出来/ : hit ? /认对了/ : /一句也没认对/); }
          await tap('[data-act=wr-gem][data-i="0"]'); assert.equal(await count('.slip[aria-pressed=true]'), 1); if (i === 2) { await tap('[data-act=wr-gem][data-i="0"]'); assert.equal(await count('.slip[aria-pressed=true]'), 0); } await audit(`open-${i}`); await tap('[data-act=wr-next]');
        }
        assert.equal(await count('.leaf'), 3); assert.equal(await count('.leaf .gem'), 2); await audit('over'); await tap('[data-act=poster][data-page="1"]'); await painted(); await audit('poster'); if (shots) fs.writeFileSync(path.join(shots, tag + '-made.png'), Buffer.from((await js(`document.querySelector('#poster img').src`)).split(',')[1], 'base64')); await tap('#menu [data-act=menu-close]');
        assert.match(await page(), /已经收上书架/); await tap('.over [data-act=poster][data-whole]'); await painted(2120); await audit('whole'); assert.match(await js(`document.querySelector('#poster img').alt`), /外婆把<b>月亮&借给了我/); if (shots) fs.writeFileSync(path.join(shots, tag + '-book.png'), Buffer.from((await js(`document.querySelector('#poster img').src`)).split(',')[1], 'base64')); await tap('#menu [data-act=menu-close]');
        await tap('[data-act=wr-out]'); assert.equal(await rec(), null); assert.deepEqual(await js(`JSON.parse(localStorage.getItem('dream-mailbox-album')).map(x=>x.line)`), ['w:好', 'w:外婆把<b>月亮&借给了我']); assert.match(await page(), /看图各写一句/);
        // 书架：从首页翻开，单页和整本都能做成图片，扔掉要点两下
        const back = '#menu [data-act=shelf-open]', kept = () => js(`JSON.parse(localStorage.getItem('dream-mailbox-shelf')).length`); await reload(); await home(); await tap('[data-act=write]'); assert.match(await js(`document.getElementById('mn-body').innerText`), /翻看写过的 1 本/); await audit('setup-shelf');
        await tap('[data-act=shelf]'); assert.equal(await count('.spine'), 1); await audit('shelf'); await twice('.spine'); assert.deepEqual([await count('#menu .leaf'), await count('#menu .leaf .gem'), await count('#menu .leaf b b')], [3, 2, 0]); assert.equal(await kept(), 1, '双击翻开不应误扔');
        await tap('#menu [data-act=poster][data-page="0"]'); await painted(); await tap(back); await tap('#menu [data-act=poster][data-whole]'); await painted(2120); await audit('shelf-poster'); await tap(back);
        await tap('[data-act=shelf-del]'); assert.equal(await kept(), 1, '第一下只是问'); await tap('[data-act=shelf-del]'); assert.equal(await kept(), 0); assert.equal(await count('.spine'), 0); await tap('#menu [data-act=menu-close]');
      }
      tag = 'write-trio'; await size(320, 568); await fresh(); await home(); await tap('[data-act=write]'); await tap('[data-act=wr-people][data-n=trio]'); await js(`document.getElementById('name-1').value='外婆家的'`); await tap('[data-act=wr-people][data-n=quad]'); assert.equal(await js(`document.getElementById('name-1').value`), '外婆家的'); await audit('setup'); await tap('[data-act=wr-people][data-n=trio]'); await tap('[data-act=wr-start]');
      for (const [k, n] of [['甲', 0], ['外婆家的', 1], ['丙', 2]]) {
        assert.match(await page(), new RegExp(`请把手机交给${k}`)); assert.equal(await count('.pic'), 0); assert.doesNotMatch(await js(`document.getElementById('app').innerHTML`), /秘密/, '交接页不应带出别人写的'); if (n === 1) await audit('cover'); await twice('[data-act=wr-take]'); assert.equal(await count('[data-act=wr-swap]'), n ? 0 : 1);
        await type(n === 2 ? '秘密一' : n ? '秘密二' : '秘密一'); if (n === 1) { await js(`Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));delete document.hidden`); assert.equal(await count('.pic'), 0); await tap('[data-act=wr-take]'); assert.equal(await js(`document.getElementById('wr-own').value`), '秘密二'); assert.doesNotMatch(await js(`document.getElementById('app').innerHTML`), /秘密一/); await audit('typed'); }
        await tap('[data-act=wr-write]');
      }
      assert.equal(await count('.read p.slip'), 4); await audit('guess'); await tap('[data-act=wr-open]'); assert.match(await page(), /甲和丙写了一模一样的话/); await audit('open'); await tap('[data-act=wr-next]'); assert.match(await page(), /第 2 张/);
      await js(`dispatchEvent(new StorageEvent('storage',{key:'${W}',newValue:'x'}))`); await sleep(100); assert.match(await page(), /写到第 2 张/); // 另一个标签页接着写了，这边停手
      await js(`localStorage.setItem('${W}','{"id":1}')`); await reload(); await home(); assert.match(await page(), /看图各写一句/, '坏存档当作没有'); console.log('✓ 同图异梦');
    }
    { // 阿远：双数种子的单人局由他坐第三席，存档、提示、重玩都认得；单数种子还是小潮
      tag = 'guest'; await size(390, 844); await js('localStorage.clear()'); await cdp('Page.navigate', { url: base + '?seed=8' }); await sleep(300); await home(); await tap('[data-n="4"]'); await tap('[data-mode=solo]'); assert.match(await page(), /阿远看重寓意/); assert.doesNotMatch(await page(), /小潮/); await audit('hand');
      await reload(); assert.match(await page(), /阿远/); for (let i = 0; i < 4; i++) { if (await has('[data-act=ask]')) { await tap('.card:not(:has(.own))'); if (await has('.slip:not([disabled])')) await tap('.slip:not([disabled])'); await tap('#pv-send'); if (await open('confirm')) await tap('#cf-ok'); if (await has('[data-act=open-votes]')) await tap('[data-act=open-votes]'); } if (!(await has('[data-act=skip]'))) { await tap('.card:not(:has(.own))'); await tap('#pv-send'); } await settle(); assert.doesNotMatch(await page(), /undefined|小潮/); await tap('[data-act=next]'); }
      await tap('[data-act=again]'); assert.equal(await js(`JSON.parse(localStorage.getItem('dream-mailbox-1')).guest`), true); assert.match(await page(), /阿远/); await js('localStorage.clear()'); console.log('✓ 阿远');
    }
    { // 快速局：选四轮，记住选择，走到总分；途中刷新直接亮完，减少动态效果时不分步
      tag = 'quick'; await size(320, 568); await js('localStorage.clear()'); await cdp('Page.navigate', { url: base + '?seed=7' }); await sleep(300); await home();
      assert.equal(await js(`document.querySelector('[data-act=rounds][aria-pressed=true]').dataset.n`), '8'); await tap('[data-n="4"]'); assert.equal(await count('[data-act=rounds][aria-pressed=true]'), 1); await audit('home');
      await cdp('Page.reload'); await sleep(300); await home(); assert.equal(await js(`document.querySelector('[data-act=rounds][aria-pressed=true]').dataset.n`), '4'); await tap('[data-mode=solo]'); assert.match(await js(`document.querySelector('.note').textContent`), /共 4 轮/);
      await tap('.card'); await tap('.slip'); await tap('#pv-send'); await tap('#confirm [data-act=lock]'); await tap('[data-act=open-votes]'); assert.equal(await has('[data-act=skip]'), true); await cdp('Page.reload'); await sleep(600); assert.equal(await count('.score'), 1, '揭晓途中刷新应直接亮完');
      await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      for (let i = 2; i <= 4; i++) { await tap('[data-act=next]'); await tap('.card'); await tap('#pv-send'); const o = await js(`[...document.querySelectorAll('.card')].findIndex(c=>c.querySelector('.own'))`); await tap(`.card[data-i="${(o + 1) % 4}"]`); await tap('#pv-send'); assert.equal(await count('.score'), 1); }
      await cdp('Emulation.setEmulatedMedia', { features: [] }); assert.equal(await js(`document.querySelector('[data-act=next]').textContent`), '看总分'); await tap('[data-act=next]'); assert.equal(await count('details'), 4); assert.match(await js(`document.querySelector('.bond').textContent`), /2 次机会|都没对上/); await audit('over');
      await tap('[data-act=again]'); assert.equal(await js(`JSON.parse(localStorage.getItem('${KEY}')).rounds`), 4); await size(390, 844); console.log('✓ 四轮快速局');
    }
    { // 机器水平：首页选，记得住，写进存档；菜单和提示说明当前档，同牌重玩、换一局都不变，投错说明照样通顺
      tag = 'level'; await size(320, 568); for (const [lv, note] of [['easy', /机器是新手。阿灯只看物件，小潮只看动作，石头只看气氛/], ['hard', /机器是老手。阿灯看重物件.*过分的图不投/]]) {
        await js('localStorage.clear()'); await cdp('Page.navigate', { url: base + '?seed=7' }); await sleep(300); await home(); assert.equal(await js(`document.querySelector('[data-act=level][aria-pressed=true]').dataset.n`), 'mid'); await tap('[data-act=rounds][data-n="4"]'); await tap(`[data-act=level][data-n=${lv}]`); assert.equal(await count('[data-act=level][aria-pressed=true]'), 1); await audit('home-' + lv);
        await cdp('Page.reload'); await sleep(300); await home(); assert.equal(await js(`document.querySelector('[data-act=level][aria-pressed=true]').dataset.n`), lv, '记住上次选的水平'); await tap('[data-mode=solo]'); const saved = () => js(`JSON.parse(localStorage.getItem('${KEY}')).level`); assert.equal(await saved(), lv);
        await tap('[data-act=menu]'); assert.match(await js(`document.getElementById('mn-body').textContent`), note); await audit('menu-' + lv); await tap('[data-act=menu-close]');
        for (let i = 1; i <= 4; i++) {
          if (i === 1) { await tap('.card'); await tap('.slip'); await tap('#pv-send'); await tap('#confirm [data-act=lock]'); await tap('[data-act=open-votes]'); }
          else { await tap('.card'); await tap('#pv-send'); const o = await js(`[...document.querySelectorAll('.card')].findIndex(c=>c.querySelector('.own'))`); await tap(`.card[data-i="${(o + 1) % 4}"]`); await tap('#pv-send'); }
          await settle(); const why = await js(`[...document.querySelectorAll('.why li')].map(e=>e.textContent).join()`); assert.doesNotMatch(why, /undefined|null|「」/); if (i === 2) { await cdp('Page.reload'); await sleep(600); assert.equal(await js(`[...document.querySelectorAll('.why li')].map(e=>e.textContent).join()`), why, '刷新后说明不变'); }
          await tap('[data-act=next]');
        }
        await tap('summary'); await audit('over'); await tap('[data-act=again]'); assert.equal(await saved(), lv); assert.match(await js(`document.querySelector('.draft').textContent`), lv === 'easy' ? /只看物件/ : /看重物件/);
      } await js('localStorage.clear()'); await size(390, 844); console.log('✓ 机器水平');
    }
    // 一起指：交完图不再传手机；先数三下再记票，自己的图记不进去，重记、刷新、中途改轮流投都不丢不漏；牌面从不标作者
    for (const [mode, four] of [['trio', ['小明同学', '阿芳', '外婆']], ['quad', ['小明同学', '外婆家的', '阿芳', '老王']]]) for (const [w, h] of [[320, 568], [390, 844], [1363, 768]]) {
      tag = `table-${mode}-${w}`; await size(w, h); await js('localStorage.clear()'); await js(`localStorage.setItem('dream-mailbox-names',${JSON.stringify(JSON.stringify(four.concat('丁').slice(0, 4)))});localStorage.setItem('dream-mailbox-party','${mode}')`); await cdp('Page.navigate', { url: base + '?seed=7' }); await sleep(300); await home(); await tap('[data-n="4"]'); await tap(`[data-mode=${mode}]`); await audit('setup'); await tap('#mn-bar [data-act=start]');
      const saved = () => js(`JSON.parse(localStorage.getItem('${KEY}'))`), human = (g) => (mode === 'trio' ? [0, 2, 3] : [0, 1, 2, 3]).filter((i) => i !== g.speaker), say = () => js(`document.querySelector('.draft').innerText`);
      for (let r = 1; r <= (w === 320 ? 4 : 2); r++) {
        let passes = 0; for (; await has('[data-act=take]'); passes++) { if (r === 1) await audit('cover-' + passes); assert.match(await js(`document.querySelector('.stint').innerText`), /传给|放到桌上/); await tap('[data-act=take]'); await tap('.card'); if ((await saved()).phase === 'compose') { await tap('.slip:not(:disabled)'); await tap('#pv-send'); await tap('#confirm [data-act=lock]'); } else await tap('#pv-send'); }
        const g = await saved(), W = human(g); assert.equal(g.phase, 'vote'); assert.equal(passes, mode === 'quad' ? 4 : g.speaker === 1 ? 3 : 3); assert.equal(await has('.table'), true); assert.equal(await count('.card .own'), 0, '不能标出谁交了哪张'); await audit(`look-${r}`);
        await tap('.card[data-i="1"]'); assert.equal(await open('preview'), true, '没数之前点图是看大图'); assert.equal(await js(`document.getElementById('pv-send').hidden`), true); assert.doesNotMatch(await js(`document.getElementById('preview').innerText`), /你的图/); await tap('[data-act=pv-close]');
        await tap('[data-act=tb-count]'); assert.match(await say(), /^[321]$/); if (r === 1) await audit('count'); await sleep(2600); assert.match(await say(), /指了几号/); await audit(`point-${r}`);
        const put = async (i) => { const own = g.order.indexOf(i), no = (own + 1 + r % 3) % 4; await tap(`.card[data-i="${own}"]`); assert.equal((await saved()).drafts[i], null); assert.match(await js(`document.getElementById('toast').textContent`), /不能投这张/); await tap(`.card[data-i="${no}"]`); assert.equal((await saved()).drafts[i].no, no); return no; };
        await put(W[0]); if (r === 1) { await tap('[data-act=tb-redo]'); assert.equal((await saved()).drafts[W[0]], null); await put(W[0]); await cdp('Page.reload'); await sleep(600); assert.match(await say(), /指了几号/, '刷新后接着记'); }
        if (r === 2) { // 中途改成轮流投，再改回来：没确认的都清掉
          await tap('[data-act=menu]'); await audit('menu'); await tap('[data-act=ballot][data-n=pass]'); await tap('[data-act=menu-close]'); assert.equal(await has('[data-act=take]'), true); assert.deepEqual((await saved()).drafts, [null, null, null, null]); assert.equal(await count('.card'), 0);
          await tap('[data-act=take]'); const o = await js(`[...document.querySelectorAll('.card')].findIndex(c=>c.querySelector('.own'))`); await tap(`.card[data-i="${(o + 1) % 4}"]`); await tap('[data-act=menu]'); await tap('[data-act=ballot][data-n=table]'); await tap('[data-act=menu-close]'); assert.equal(await count('.card .own'), 0); assert.deepEqual((await saved()).drafts, [null, null, null, null]); await tap('[data-act=tb-count]'); await sleep(2700); await put(W[0]);
        }
        const nos = [(await saved()).drafts[W[0]].no]; for (const i of W.slice(1)) nos.push(await put(i));
        await audit(`done-${r}`); await twice('[data-act=tb-open]'); await settle(); const x = await saved(); assert.deepEqual(W.map((i) => x.votes[i]), nos); assert.equal(x.phase, 'reveal'); await tap('[data-act=next]');
      }
      if (w === 320) { await audit('over'); assert.doesNotMatch(await page(), /undefined|NaN/); if (await has('.apart') && shots) { await js(`document.querySelector('.apart').scrollIntoView()`); fs.writeFileSync(path.join(shots, tag + '-apart.png'), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64')); } }
      console.log('✓ ' + tag);
    }
    { // 颜色名：设置里打开，刷新还记得；手牌、大图、投票、揭晓都写出来，图上的字与题库一致；教学里的放大镜
      tag = 'hues'; await size(320, 568); await js('localStorage.clear()'); await cdp('Page.navigate', { url: base + '?seed=7' }); await sleep(300); await home(); await tap('[data-act=prefs]'); await audit('prefs'); await tap('[data-act=hues]'); await tap('[data-act=menu-close]'); await cdp('Page.reload'); await sleep(600); await home();
      await tap('[data-act=lesson]'); assert.equal(await count('.card .hue'), 4); await audit('lesson'); await tap('.zoom[data-i="1"]'); assert.equal(await open('preview'), true); assert.equal(await js(`document.getElementById('pv-send').hidden`), true); await audit('lesson-big'); await tap('[data-act=pv-close]'); assert.equal(await count('.card.picked'), 0, '看大图不算选'); await tap('[data-act=ls-out]');
      await tap('[data-act=daily]'); assert.equal(await count('.card .hue'), 4); await audit('daily'); await tap('[data-act=dl-out]'); await tap('[data-mode=solo]');
      assert.equal(await js(`(()=>{const h=JSON.parse(localStorage.getItem('${KEY}')).hands[0];return [...document.querySelectorAll('.card .hue')].every((e,i)=>e.textContent===Dream.cardById[h[i]].tags.hue.join(' '))&&document.querySelectorAll('.card .hue').length===4})()`), true); assert.match(await labels(), /主要是.色/); await audit('hand');
      await tap('.card'); assert.equal(await count('#pv-art .hue'), 1); await tap('.slip:not(:disabled)'); await tap('#pv-send'); await tap('#confirm [data-act=lock]'); assert.equal(await count('.card .hue'), 4); await tap('[data-act=open-votes]'); await settle(); await audit('reveal'); await tap('[data-act=menu]'); await tap('#menu [data-act=hues]'); await tap('[data-act=menu-close]'); assert.equal(await count('.card .hue'), 0); console.log('✓ 颜色名与教学放大镜');
    }
    { // 每周梦境：入口、说明、开局、中途刷新接着玩、终局记分、分享；重玩不改成绩；有未完的局先提醒
      tag = 'weekly'; const rec = () => js(`JSON.parse(localStorage.getItem('dream-mailbox-weekly'))`), body = () => js(`document.getElementById('menu').innerText`), g = () => js(`JSON.parse(localStorage.getItem('${KEY}'))`);
      const load = async () => { await cdp('Page.reload'); await sleep(700); }, finish = async () => { await js(`localStorage.setItem('${KEY}',JSON.stringify((()=>{const D=Dream,X=D.engine;let g=JSON.parse(localStorage.getItem('${KEY}'));while(g.phase!=='over')g=g.phase==='reveal'?X.act(g,{type:'next',seat:0,gameId:g.gameId,seq:g.seq}).state:D.ai.step(g,X.pending(g)[0]);return g})()))`); await load(); };
      await js('localStorage.clear()'); await load(); await home();
      for (const [w, h] of [[320, 568], [360, 640], [390, 664], [390, 780], [390, 844], [430, 932], [1363, 768]]) { await size(w, h); await audit('home-' + w + 'x' + h); await tap('[data-act=weekly]'); await audit('sheet-' + w + 'x' + h); await tap('[data-act=menu-close]'); }
      await size(320, 568); await tap('[data-mode=solo]'); await tap('[data-act=menu]'); await tap('[data-act=home]'); await tap('[data-act=weekly]'); assert.match(await body(), /第 \d+ 周.*[\s\S]*那局就不能再续/); await audit('warn'); await twice('[data-act=wk-start]'); assert.equal(await open('preview'), false, '双击开始不应误开图');
      const a = await g(); assert.deepEqual([a.rounds, a.mode, a.level], [4, 'solo', undefined]); assert.equal(a.week, await js(`Dream.weekly.of(new Date(Date.now()-new Date().getTimezoneOffset()*6e4).toISOString().slice(0,10)).week`));
      await load(); assert.deepEqual(await g(), a); await tap('[data-act=menu]'); assert.match(await body(), /这是每周梦境第/); await tap('[data-act=home]'); assert.match(await page(), /继续每周梦境第 1 轮/); assert.match(await page(), /玩到第 1 轮/); await audit('home-paused'); await tap('[data-act=weekly]'); await tap('[data-act=wk-resume]'); assert.deepEqual((await g()).hands, a.hands);
      assert.equal(await rec(), null); await finish(); const r = await rec(); assert.equal(r.length, 1); assert.equal(r[0].score, (await g()).scores[0]); assert.match(await page(), /大家拿到的牌都一样/); assert.doesNotMatch(await page(), /undefined|NaN/); await audit('over');
      await js(`Object.defineProperty(navigator,'share',{configurable:true,value:(x)=>{window.shared=x.text;return Promise.resolve()}})`); await tap('[data-act=wk-share]'); assert.match(await js('shared'), /每周梦境 第 \d+ 周，..\n我得了 \d+ 分，第 \d 名\n四轮：(\+\d ?){4}\nhttp/);
      await tap('[data-act=again]'); assert.equal((await g()).week, undefined, '重玩是普通局'); await finish(); assert.deepEqual(await rec(), r);
      await tap('[data-act=menu]'); await tap('[data-act=home]'); assert.match(await page(), new RegExp(`得了 ${r[0].score} 分`)); await js(`(()=>{const k='dream-mailbox-weekly',l=JSON.parse(localStorage.getItem(k));for(let i=1;i<8;i++)l.push({...l[0],id:'o'+i,week:new Date(Date.parse(l[0].week)-i*7*864e5).toISOString().slice(0,10)});localStorage.setItem(k,JSON.stringify(l))})()`); await load(); await tap('[data-act=weekly]'); assert.match(await body(), /8 周/); assert.equal(await has('[data-act=wk-start]'), false); await audit('done'); await tap('[data-act=menu-close]'); await js('localStorage.clear()'); await size(390, 844); await load(); console.log('✓ 每周梦境');
    }
    { // 合作局打平：两边都标成最高，标题写打平
      tag = 'team-tie'; await js('localStorage.clear()'); await js(`localStorage.setItem('${KEY}',JSON.stringify((()=>{const D=Dream,X=D.engine;for(let s=1;;s++){let g=X.newGame(s,'t','duo',['小明','阿芳'],4,true);while(g.phase!=='over')g=g.phase==='reveal'?X.act(g,{type:'next',seat:0,gameId:g.gameId,seq:g.seq}).state:D.ai.step(g,X.pending(g)[0]);const t=X.sides(g.scores);if(t[0]===t[1])return g}})()))`); await cdp('Page.reload'); await sleep(700);
      assert.equal(await js(`document.querySelector('h1').textContent`), '和机器打平了'); assert.equal(await count('.sides .top'), 2); assert.equal(await js(`new Set([...document.querySelectorAll('.sides strong')].map(e=>e.textContent)).size`), 1); await audit('over'); await js('localStorage.clear()'); await size(390, 844); console.log('✓ 合作局打平');
    }
    { // 合作局：开局时选两人一队；合计比分、配合点评逐轮核对；回看、重玩仍是合作局
      tag = 'team'; await size(320, 568); await js('localStorage.clear()'); await cdp('Page.navigate', { url: base + '?seed=7' }); await sleep(300); await home(); await tap('[data-n="4"]'); await tap('[data-mode=duo]');
      assert.equal(await js(`document.querySelector('[data-act=team][aria-pressed=true]').dataset.n`), '0'); const before = await js(`document.getElementById('team-note').textContent`);
      await js(`document.getElementById('name-0').value='小明同学';document.getElementById('name-1').value='外婆家的'`); await tap('[data-act=team][data-n="1"]'); assert.equal(await js(`document.getElementById('name-0').value`), '小明同学', '切换赢法不应清掉称呼');
      assert.notEqual(await js(`document.getElementById('team-note').textContent`), before); await audit('names'); await tap('#mn-bar [data-act=start]');
      const vote = async () => { const o = await js(`[...document.querySelectorAll('.card')].findIndex(c=>c.querySelector('.own'))`); await tap(`.card[data-i="${(o + 1) % 4}"]`); await tap('#pv-send'); };
      for (let i = 1; i <= 4; i++) {
        const said = i % 2 === 1; assert.match(await page(), /你们和机器 \d+ 比 \d+/); if (i === 1) await audit('cover'); await tap('[data-act=take]');
        if (said) { // 出题：不沾边的自写句不给投
          await tap('.card'); await tap('#pv-own'); await cdp('Input.insertText', { text: '星期二' }); await sleep(80); assert.equal(await js(`document.getElementById('pv-send').disabled`), true); assert.match(await js(`document.getElementById('pv-read').textContent`), /再加个词/);
          await tap('.slip:not(:disabled)'); await tap('#pv-send'); await tap('#confirm [data-act=lock]'); await tap('[data-act=take]'); await tap('.card'); await tap('#pv-send'); await vote();
        } else { await tap('.card'); await tap('#pv-send'); await tap('[data-act=take]'); await tap('.card'); await tap('#pv-send'); await vote(); await tap('[data-act=take]'); await vote(); }
        await settle(); await audit('reveal-' + i);
        const x = await js(`(()=>{const h=JSON.parse(localStorage.getItem('${KEY}')).history.at(-1);return {h,sum:[...document.querySelectorAll('.sum b')].map(e=>Number(e.textContent)),say:document.querySelector('.team-say').textContent}})()`), hit = (k) => x.h.votes[k] !== null && x.h.options[x.h.votes[k]].author === x.h.speaker;
        assert.deepEqual(x.sum, [x.h.scores[0] + x.h.scores[2], x.h.scores[1] + x.h.scores[3]]); assert.doesNotMatch(x.say, /undefined|NaN/); if (said) assert.equal(/看懂了/.test(x.say.split('，')[0]) && !/^机器/.test(x.say), hit(i === 1 ? 2 : 0), x.say);
        if (i === 2) { await cdp('Page.reload'); await sleep(600); assert.deepEqual(await js(`[...document.querySelectorAll('.sum b')].map(e=>Number(e.textContent))`), x.sum); }
        await tap('[data-act=next]');
      }
      { const d = await js(`Dream.bonds.duet(JSON.parse(localStorage.getItem('${KEY}')).history)`); assert.deepEqual(await js(`[...document.querySelectorAll('.duet strong')].map(e=>parseInt(e.textContent))`), [d.pure, d.some, d.leak, d.lost]); assert.match(await page(), /这一局的配合/); assert.doesNotMatch(await page(), /undefined|NaN/); }
      const two = await js(`[...document.querySelectorAll('.sides strong')].map(e=>parseInt(e.textContent))`), h1 = await js(`document.querySelector('h1').textContent`); assert.match(h1, two[0] > two[1] ? /^小明同学和外婆家的赢了机器$/ : two[0] < two[1] ? /机器赢了/ : /打平/); assert.equal(await count('.rank li'), 6); await audit('over');
      { // 默契簿：终局记一局，刷新不重复；同牌重玩不计；首页能翻开、凑同样两位再玩、撕掉
        const book = () => js(`JSON.parse(localStorage.getItem('dream-mailbox-bonds'))`), snap = async (n) => { if (shots) fs.writeFileSync(path.join(shots, tag + n + '.png'), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64')); }, load = async () => { await cdp('Page.reload'); await sleep(700); };
        const one = await book(); assert.deepEqual([one.length, one[0].a, one[0].b, one[0].games.length], [1, '小明同学', '外婆家的', 1]); assert.match(await js(`document.querySelector('.long').textContent`), /第一次记进默契簿/); await js(`document.querySelector('.long').scrollIntoView({block:'center'})`); await snap('-long');
        await load(); assert.deepEqual(await book(), one); assert.doesNotMatch(await page(), /没有计进去/);
        await js(`(()=>{const k='${KEY}',g=JSON.parse(localStorage.getItem(k));localStorage.setItem(k,JSON.stringify({...g,gameId:'zz'}))})()`); await load(); assert.deepEqual(await book(), one); assert.match(await page(), /没有计进去/);
        await js(`(()=>{const k='dream-mailbox-bonds',l=JSON.parse(localStorage.getItem(k)),g=l[0].games[0];l[0].games=[g,...[1,2,3,4,5].map(i=>({...g,id:'x'+i,seed:900+i,day:'2026-12-2'+i}))];l.push({a:'<b>',b:'x',games:[g]},{a:'阿强',b:'小红',games:[g]});localStorage.setItem(k,JSON.stringify(l))})()`); await load(); assert.match(await js(`document.querySelector('.long').textContent`), /一起玩过 6 局，12 次机会对上/);
        await tap('.over [data-act=bonds]'); assert.equal(await count('.bond-list li'), 2); assert.equal(await has('[data-act=bond-play]'), false, '牌局里不提供另开一局'); await tap('[data-act=menu-close]');
        await tap('[data-act=menu]'); await tap('[data-act=home]'); await audit('home-bonds');
        await js(`localStorage.setItem('dream-mailbox-album',JSON.stringify([{card:'c05',line:'s08',day:'2026-12-01'}]))`); await load(); for (const [w, h] of [[320, 568], [390, 844], [1363, 768]]) { await size(w, h); assert.equal(await count('.home .tools .link'), 3); await audit('home-tools-' + w); } await size(320, 568); await js(`localStorage.removeItem('dream-mailbox-album')`); await load(); await tap('[data-act=bonds]'); await snap('-bonds'); assert.deepEqual(await js(`[...document.querySelectorAll('.bond-list button')].filter(b=>{b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return r.width<44||r.height<44||r.right>innerWidth||!b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}).length`), 0); assert.doesNotMatch(await js(`document.getElementById('mn-body').innerText`), /undefined|NaN/);
        await tap('[data-act=bond-play][data-i="1"]'); assert.deepEqual(await js(`[...document.querySelectorAll('.names input')].map(e=>e.value)`), ['阿强', '小红']); await audit('bond-names'); await tap('[data-act=menu-close]');
        await tap('[data-act=bonds]'); await tap('[data-act=bond-del][data-i="1"]'); assert.equal((await count('.bond-list li')), 2); await tap('[data-act=bond-del][data-i="1"]'); assert.equal(await count('.bond-list li'), 1); await tap('[data-act=menu-close]');
        await tap('[data-act=bonds]'); await tap('[data-act=bond-play]'); await tap('#mn-bar [data-act=start]'); assert.deepEqual(await js(`JSON.parse(localStorage.getItem('${KEY}')).names`), ['小明同学', '外婆家的']);
        await js(`localStorage.setItem('${KEY}',JSON.stringify((()=>{const D=Dream,X=D.engine;let g=JSON.parse(localStorage.getItem('${KEY}'));while(g.phase!=='over')g=g.phase==='reveal'?X.act(g,{type:'next',seat:0,gameId:g.gameId,seq:g.seq}).state:D.ai.step(g,X.pending(g)[0]);return g})()))`); await load(); // 走到终局，接着测“同牌重玩”
      }
      await tap('[data-act=again]'); assert.equal(await js(`JSON.parse(localStorage.getItem('${KEY}')).team`), true); await tap('[data-act=menu]'); assert.match(await js(`document.getElementById('mn-body').textContent`), /两人的分加在一起/); await audit('menu'); await tap('[data-act=home]'); assert.match(await page(), /继续双人合作局第 1 轮/);
      await tap('[data-mode=duo]'); assert.equal(await js(`document.querySelector('[data-act=team][aria-pressed=true]').dataset.n`), '1', '记住上次的赢法'); await tap('[data-act=menu-close]'); await size(390, 844); console.log('✓ 双人合作局');
    }
    // 三人、四人局：最窄屏走完四轮，每次交接都遮屏且只露出公开的那句话；传机顺序、聊天引子、终局小奖、重玩都核对
    for (const [mode, four, turns] of [['trio', ['小明同学', '阿芳', '外婆'], [['0', '2', '3', '2'], ['2', '3', '0', '3', '2'], ['2', '3', '0', '3'], ['3', '0', '2', '0']]], ['quad', ['小明同学', '外婆家的', '阿芳', '老王'], [['0', '1', '2', '3', '2', '1'], ['1', '2', '3', '0', '3', '2'], ['2', '3', '0', '1', '0', '3'], ['3', '0', '1', '2', '1', '0']]]]) {
      tag = mode; await size(320, 568); await js('localStorage.clear()'); await cdp('Page.navigate', { url: base + '?seed=7' }); await sleep(300); await home(); await tap('[data-n="4"]'); await tap('[data-mode=duo]');
      await js(`document.getElementById('name-0').value='小明同学'`); await tap(`[data-act=people][data-n=${mode}]`); assert.equal(await js(`document.getElementById('name-0').value`), '小明同学', '换人数不应清掉称呼'); assert.equal(await count('.names input'), four.length); assert.equal(await has('[data-act=team]'), false);
      await js(`${JSON.stringify(four)}.forEach((x,i)=>{document.getElementById('name-'+i).value=x})`); await audit('names'); assert.equal(await js(`document.querySelector('[data-act=ballot][aria-pressed=true]').dataset.n`), 'table'); await tap('[data-act=ballot][data-n=pass]'); assert.equal(await js(`document.getElementById('name-1').value`), four[1], '换投票方式不应清掉称呼'); await tap('#mn-bar [data-act=start]');
      const seat = mode === 'trio' ? [four[0], '阿灯', four[1], four[2]] : four, saved = () => js(`JSON.parse(localStorage.getItem('${KEY}'))`), seen = {};
      for (let r = 1; r <= 4; r++) {
        for (let k = 0; k < turns[r - 1].length; k++) {
          const who = Number(turns[r - 1][k]), g = await saved(); assert.equal(await js(`document.querySelector('h1').textContent`), '请把手机交给' + seat[who], `第 ${r} 轮第 ${k + 1} 次`);
          assert.equal(await count('.card,.stamp,dialog[open]'), 0); assert.equal(await count('.cover .q'), g.line ? 1 : 0); if (r < 3) await audit(`cover-${r}-${k}`);
          if (r === 2 && k === 1) { await cdp('Page.reload'); await sleep(600); assert.equal(await js(`document.querySelector('h1').textContent`), '请把手机交给' + seat[who], '刷新后仍交给同一位'); }
          await tap('[data-act=take]'); assert((await js(`document.querySelector('.seats .me').textContent`)).includes(seat[who]));
          const show = await js(`[...document.querySelectorAll('.card')].map(c=>c.getAttribute('aria-label').split('：')[1]).join('|')`); if (g.phase !== 'vote') { for (const o in seen) if (Number(o) !== who) assert(!show.split('|').some((x) => seen[o].split('|').includes(x)), '看到了别人的手牌'); seen[who] = show; }
          if (r < 3) await audit(`turn-${r}-${k}`);
          if (g.phase === 'compose') { await tap('.card'); assert.match(await js(`document.getElementById('pv-read').textContent`), mode === 'quad' ? /写什么都行/ : /机器只认得/); if (r === 1) { await tap('#pv-own'); await cdp('Input.insertText', { text: '星期二的味道' }); await sleep(80); } else await tap('.slip:not(:disabled)'); await tap('#pv-send'); await tap('#confirm [data-act=lock]'); continue; }
          if (g.phase === 'submit') { await tap('.card'); await tap('#pv-send'); }
          if ((await saved()).phase === 'vote' && !(await has('[data-act=take]'))) { const o = await js(`[...document.querySelectorAll('.card')].findIndex(c=>c.querySelector('.own'))`); await tap(`.card[data-i="${(o + 1 + k % 3) % 4}"]`); await tap('#pv-send'); } // 手里正拿着手机的人接着投
        }
        await settle(); await audit('reveal-' + r); const t = await page(); assert.doesNotMatch(t, /undefined|NaN|「」/); if (mode === 'quad') assert.doesNotMatch(t, /机器|阿灯|石头/);
        assert.equal(await count('.gems .thumb'), 4); assert((await js(`document.querySelector('.ask-each').textContent`)).length > 8); const h = (await saved()).history; assert.equal(h.length, r); await tap('[data-act=next]');
      }
      const end = await page(), hist = (await saved()).history; assert.doesNotMatch(end, /undefined|NaN|「」/); assert.equal(await count('.bond + ul li'), mode === 'trio' ? 3 : 6); await audit('over');
      const lure = [0, 1, 2, 3].map((i) => hist.reduce((n, h) => n + h.rows[i].lure, 0)), m = Math.max(...lure); if (m) assert((await js(`document.querySelector('.honours li:last-child').textContent`)).includes(`${seat.filter((_, i) => lure[i] === m).join('、')}，${lure.filter((x) => x === m).length > 1 ? '各' : ''}骗到 ${m} 票`));
      if (shots) { await js(`document.querySelector('.bond').scrollIntoView({block:'start'})`); fs.writeFileSync(path.join(shots, tag + '-bond.png'), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64')); }
      await tap('[data-act=again]'); assert.deepEqual([(await saved()).mode, (await saved()).names], [mode, four]); await tap('[data-act=menu]'); await audit('menu'); await tap('[data-act=home]'); assert.match(await page(), mode === 'trio' ? /继续三人局第 1 轮/ : /继续四人局第 1 轮/);
      await tap(`[data-mode=${mode}]`); assert.deepEqual(await js(`[...document.querySelectorAll('.names input')].map(e=>e.value)`), four, '记住人数和称呼'); await audit('names-again'); await tap('[data-act=people][data-n=duo]'); await tap('#mn-bar [data-act=start]'); assert.equal((await saved()).mode, 'duo', '在表单里改人数后按改过的开局');
      await js('localStorage.clear()'); await size(390, 844); console.log('✓ ' + (mode === 'trio' ? '三人局' : '四人局'));
    }
    { // 宽屏：图和分数并排，不横向滚动；各页按钮都够得着；揭晓时不滚动就看得到四张图和谁骗到谁
      for (const [w, h] of [[1363, 768], [1920, 1080]]) {
        tag = w + 'x' + h; await size(w, h); await js('localStorage.clear()'); await cdp('Page.navigate', { url: base + '?seed=7' }); await sleep(300); await home(); await audit('home'); const box = (sel) => js(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return {l:r.left,r:r.right,t:r.top,b:r.bottom,w:r.width}})()`);
        await tap('[data-act=lesson]'); await audit('lesson'); await tap('.card[data-i="0"]'); await tap('[data-act=ls-vote]'); await audit('lesson-score'); await tap('[data-act=ls-write]'); await audit('lesson-write'); await tap('[data-act=ls-out]');
        await tap('[data-act=daily]'); await audit('daily'); await tap('.card'); await tap('#pv-send'); await audit('daily-open'); await tap('[data-act=dl-out]');
        await tap('[data-mode=solo]'); await audit('hand'); let a = await box('.hand'), b = await box('.screen .bar'); assert(a.r <= b.l && a.w > 560, JSON.stringify([a, b])); await tap('.card'); await audit('preview'); a = await box('#pv-art'); b = await box('#pv-lines'); assert(a.r <= b.l && a.w > 560);
        await tap('.slip'); await tap('#pv-send'); await audit('confirm'); await tap('#confirm [data-act=lock]'); await tap('[data-act=open-votes]'); await audit('act'); await settle(); await audit('reveal'); await js('scrollTo(0,0)');
        a = await box('.reveal .hand'); b = await box('.fooled'); assert(a.r <= b.l && a.b <= h && b.b <= h, JSON.stringify([a, b])); assert.equal(await count('.wires path'), 3); await tap('.more summary'); assert(await js(`(()=>{const s=document.querySelector('.wires'),r=s.getBoundingClientRect();return Math.abs(s.viewBox.baseVal.height-r.height)<2})()`), '展开后连线错位'); await audit('reveal-open'); a = await box('.stick .main'); assert(a.b <= h && a.t > 0); await tap('[data-act=next]'); await tap('.card'); await audit('submit');
        await tap('#pv-send'); await audit('vote'); await js('localStorage.clear()');
      }
      await size(390, 844); console.log('✓ 宽屏');
    }
    { // 音效：点按后才建立音频，各环节真的有声波输出；关掉后不再发声并记住；没有音频接口也照常玩
      tag = 'sound'; const probe = `(()=>{const A=window.AudioContext;window.made=0;window.starts=[];window.AudioContext=class extends A{constructor(){super();window.made++;window.ctx=this}};for(const T of [OscillatorNode,AudioBufferSourceNode]){const f=T.prototype.start;T.prototype.start=function(t){window.starts.push(t-window.ctx.currentTime);return f.call(this,t)}}})()`;
      const p1 = (await cdp('Page.addScriptToEvaluateOnNewDocument', { source: probe })).identifier; await js('localStorage.clear()'); await cdp('Page.navigate', { url: base + '?seed=7' }); await sleep(600);
      const heard = async () => { const n = await js('window.starts.splice(0).map(x=>+x.toFixed(2))'); return n; };
      assert.equal(await js('window.made'), 0); await tap('[data-mode=solo]'); await tap('.card'); await tap('.slip'); await tap('#pv-send'); assert.equal((await heard()).length, 0, '翻看不出声'); await tap('#confirm [data-act=lock]'); assert((await heard()).length > 0); assert.equal(await js('window.made+window.ctx.state'), '1running');
      const level = await js(`(async()=>{const c=window.ctx,n=c.createAnalyser(),real=AudioNode.prototype.connect;AudioNode.prototype.connect=function(d,...a){if(this instanceof GainNode)real.call(this,n);return real.call(this,d,...a)};Dream.sound.play('good');AudioNode.prototype.connect=real;let m=0;const d=new Float32Array(n.fftSize);for(let i=0;i<12;i++){await new Promise(r=>setTimeout(r,30));n.getFloatTimeDomainData(d);for(const x of d)m=Math.max(m,Math.abs(x))}return m})()`); assert(level > 0.02 && level <= 1, '声波幅度 ' + level); await heard();
      await tap('[data-act=open-votes]'); const v = await heard(); assert.equal(v.length, 3, '三票三声'); assert(v[0] < v[1] && v[1] < v[2]); await tap('[data-act=skip]'); assert((await heard()).length > 0); await tap('.gems .thumb'); assert((await heard()).length > 0); await tap('.gems .thumb'); assert.equal((await heard()).length, 0, '撤章不出声');
      await tap('[data-act=menu]'); await audit('menu'); await tap('[data-act=sound]'); assert.equal(await js(`document.querySelector('#menu [data-act=sound]').textContent`), '声音关'); await tap('[data-act=menu-close]'); await tap('[data-act=next]'); await tap('.card'); await tap('#pv-send'); assert.equal((await heard()).length, 0);
      await cdp('Page.reload'); await sleep(600); await tap('[data-act=menu]'); await tap('[data-act=home]'); await tap('[data-act=prefs]'); assert.equal(await js(`document.querySelector('#menu [data-act=sound]').textContent`), '声音关', '刷新后仍记得'); await tap('#menu [data-act=sound]'); assert((await heard()).length > 0, '打开时给一声'); await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: p1 });
      const p2 = (await cdp('Page.addScriptToEvaluateOnNewDocument', { source: 'delete window.AudioContext;delete window.webkitAudioContext' })).identifier; await cdp('Page.reload'); await sleep(600); await tap('[data-act=resume],.card').catch(() => {}); await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: p2 });
      assert.equal(await js(`typeof AudioContext`), 'undefined'); await js(`Dream.sound.play('good')`); console.log('✓ 音效');
    }
    { // 跨午夜：开着没猜完就过了零点，照旧猜完那一天的；另一个标签页先记了新一天，也不错位、不覆盖新的；首页隔夜回来换成新的一天
      tag = 'midnight'; await size(390, 844); await js('localStorage.clear()'); const shift = await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(()=>{const R=Date;let off=0;window.__day=(t)=>{off=t-R.now()};window.Date=class extends R{constructor(...a){a.length?super(...a):super(R.now()+off)}static now(){return R.now()+off}};window.__day(new R(2027,0,9,23,58).getTime())})()` });
      const rec = () => js(`JSON.parse(localStorage.getItem('dream-mailbox-daily'))`), wake = (d) => js(`window.__day(new Date(2027,0,${d},0,3).getTime());document.dispatchEvent(new Event('visibilitychange'))`), hint = () => js(`document.querySelector('[data-act=daily]').innerText`);
      const guessOne = async () => { await tap('.card'); await tap('#pv-send'); assert.equal(await has('[data-act=dl-next]'), true); }, all = async (n) => { for (let i = 0; i < n; i++) { await guessOne(); await tap('[data-act=dl-next]'); } };
      await cdp('Page.navigate', { url: base }); await sleep(600); await home(); await tap('[data-act=daily]'); await guessOne(); await tap('[data-act=dl-next]'); await wake(10); assert.match(await page(), /第 2 封/, '过了零点不换题');
      await all(2); let r = await rec(); assert.deepEqual([r.day, r.last, r.days, r.run], ['2027-01-09', '2027-01-09', 1, 1]); await tap('[data-act=dl-out]'); assert.doesNotMatch(await hint(), /今天猜中/); await tap('[data-act=daily]'); await all(3); r = await rec(); assert.deepEqual([r.day, r.days, r.run], ['2027-01-10', 2, 2]); await tap('[data-act=dl-out]');
      assert.match(await hint(), /今天猜中/); await wake(11); assert.doesNotMatch(await hint(), /今天猜中/, '隔夜回到首页，题要换新');
      await tap('[data-act=daily]'); await guessOne(); await cdp('Page.reload'); await sleep(600); await wake(11); await tap('[data-act=daily]'); assert.match(await page(), /第 2 封/);
      const next = await js(`(()=>{const Y=Dream.daily,d=Y.of('2027-01-12');let r=Y.record(JSON.parse(localStorage.getItem('dream-mailbox-daily')),d);r=Y.choose(d,r,0);localStorage.setItem('dream-mailbox-daily',JSON.stringify(r));return r})()`);
      await all(2); assert.match(await page(), /今天/); assert.deepEqual(await rec(), next, '不能盖掉新一天的记录'); assert.doesNotMatch(await page(), /undefined|NaN/); await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: shift.identifier }); await js('localStorage.clear()'); console.log('✓ 跨午夜');
    }
    { // 四字称呼加 20 字自写句，最窄屏下不撑破
      tag = 'long'; const D = globalThis.Dream, E = D.engine; await size(320, 568);
      let g = E.newGame(5, 'long', 'duo', ['小明同学', '外婆家的']); const go = (type, x) => { const r = E.act(g, { type, seat: 0, gameId: g.gameId, seq: g.seq, ...x }); assert(r.ok, r.error); g = r.state; };
      go('draft', { card: g.hands[0][0], line: 'w:WWWWWWWWWWWWWWWWWWWW' }); go('lock'); while (g.phase === 'submit') g = D.ai.step(g, E.pending(g)[0]);
      await put(g); await audit('cover'); await tap('[data-act=take]'); await audit('vote'); await tap('.zoom'); await audit('big');
      while (g.phase !== 'reveal') g = D.ai.step(g, E.pending(g)[0]); await put(g); await audit('reveal');
      const bad = await js(`[...document.querySelectorAll('.seats b,.seats span,.card .tag')].filter(e=>e.scrollWidth>e.clientWidth+1||e.getBoundingClientRect().right>e.parentNode.getBoundingClientRect().right+1).map(e=>e.textContent)`); assert.deepEqual(bad, []);
      await size(390, 844); console.log('✓ 四字称呼与 20 字长句');
    }
    { // 卡顿时弹层的 close 事件会晚到。离上一下已超过 350 毫秒的点击，即使落在同一位置也不能吞掉；真正的双击仍要挡住
      tag = 'lag'; for (const quick of [false, true]) {
        await js('localStorage.clear()'); await cdp('Page.navigate', { url: base + '?seed=7' }); await sleep(600); await tap('[data-mode=duo]'); const p = await at('#mn-bar [data-act=menu-close]');
        await js(`(()=>{const b=document.querySelector('[data-mode=solo]');b.style.cssText='position:fixed;width:80px;left:${p.x - 40}px;top:${p.y - 22}px';const click=(t)=>{const e=new MouseEvent('click',{bubbles:true,detail:1,clientX:${p.x},clientY:${p.y}});Object.defineProperty(e,'timeStamp',{value:t});return e},t=performance.now();
          document.querySelector('#mn-bar [data-act=menu-close]').dispatchEvent(click(t));return new Promise(r=>document.getElementById('menu').addEventListener('close',()=>{b.dispatchEvent(click(${quick ? 't+60' : 'Math.max(t+400,performance.now()+1)'}));r()},{once:true}))})()`);
        await sleep(300); assert.equal(await count('.card'), quick ? 0 : 4, quick ? '双击未挡住' : '正常点击被吞');
      } console.log('✓ 卡顿时的连续点击');
    }
    { // 中文输入法：选字途中的拼音不算草稿，上屏后才算；删空后草稿撤掉
      tag = 'ime'; await js('localStorage.clear()'); await cdp('Page.navigate', { url: base + '?seed=7' }); await sleep(600); await tap('[data-mode=solo]'); await tap('.card'); await tap('#pv-own');
      const draft = () => js(`(JSON.parse(localStorage.getItem('${KEY}')).drafts[0]||{}).line||''`), off = () => js(`document.getElementById('pv-send').disabled`);
      const word = await js(`(()=>{const id=JSON.parse(localStorage.getItem('${KEY}')).hands[0][0];return Dream.cardById[id].tags.obj.find(x=>Dream.lineOf('w:'+x).tags.obj.includes(x))})()`);
      for (const t of ['l', 'lao', 'lao di fang']) { await cdp('Input.imeSetComposition', { text: t, selectionStart: t.length, selectionEnd: t.length }); await sleep(50); assert.equal(await draft(), '', '拼音不应写进草稿'); assert.equal(await off(), true); }
      await cdp('Input.insertText', { text: word }); await sleep(100); assert.equal(await js(`document.getElementById('pv-own').value`), word); assert.equal(await draft(), 'w:' + word); assert.equal(await off(), false);
      await cdp('Input.imeSetComposition', { text: 'hui', selectionStart: 3, selectionEnd: 3 }); await sleep(50); assert.equal(await draft(), 'w:' + word); await cdp('Input.insertText', { text: '回家' }); await sleep(100); assert.equal(await draft(), 'w:' + word + '回家');
      await js(`document.getElementById('pv-own').select()`); await key('Backspace', 8); assert.equal(await draft(), ''); assert.equal(await off(), true); console.log('✓ 输入法选字');
    }
    { // 两个标签页：一边走了一步，另一边停手；接回来后是最新进度
      tag = 'tabs'; await js('localStorage.clear()'); await cdp('Page.navigate', { url: base + '?seed=7' }); await sleep(600); await tap('[data-mode=solo]'); await tap('.card');
      await js(`new Promise(r=>{const f=document.createElement('iframe');f.id='two';f.src=location.href;f.onload=r;document.body.append(f)})`); await sleep(500);
      await js(`(()=>{const d=document.getElementById('two').contentDocument;d.querySelector('.card').click();return new Promise(r=>setTimeout(()=>{d.querySelector('.slip').click();setTimeout(r,300)},500))})()`);
      assert.match(await page(), /另一个标签页/); assert.equal(await count('dialog[open]'), 0); assert.equal(await js(`document.getElementById('pv-art').innerHTML`), '');
      await js(`document.getElementById('two').style.display='none'`); await sleep(400); await audit('away'); await tap('[data-act=reclaim]'); assert.equal(await count('.card.picked'), 1);
      await tap('[data-act=clear]'); assert.match(await js(`document.getElementById('two').contentDocument.getElementById('app').textContent`), /另一个标签页/);
      await js(`document.getElementById('two').remove()`); console.log('✓ 两个标签页不互相覆盖');
    }
    // 刘海安全区与其他常见可视高度：各屏逐一检查，按钮和标题都要避开安全区
    for (const [w, h, top, bottom] of [[390, 844, 47, 34], [430, 932, 59, 34], [375, 812, 44, 34], [375, 553, 0, 0], [390, 664, 0, 0], [412, 732, 0, 0], [360, 640, 0, 0], [844, 390, 0, 21]]) {
      tag = `safe-${w}x${h}`; await size(w, h); await cdp('Emulation.setSafeAreaInsetsOverride', { insets: { top, topMax: top, bottom, bottomMax: bottom } });
      const wide = w > h, look = async (name) => {
        if (!wide) await audit(name); else if (shots) fs.writeFileSync(path.join(shots, `${tag}-${name}.png`), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64'));
        const bad = await js(`(()=>{const t=[...document.querySelectorAll('dialog[open]')].pop()||document.getElementById('app'),o=[];if(document.documentElement.scrollWidth>innerWidth)o.push('横向滚动');
          for(const e of t.querySelectorAll('h1,h2,.seats,.bar .btn,.icon')){if(e.closest('details')||(!t.matches('dialog')&&document.querySelector('.stick')&&!e.closest('.stick')))continue;if(${wide}&&!t.matches('dialog'))e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();if(!r.width)continue;if((${!wide}&&r.top<${top})||r.bottom>innerHeight-${wide ? 0 : bottom}+.5)o.push((e.className||e.tagName)+' '+r.top+'~'+r.bottom)}return o})()`);
        assert.equal(bad.join('；'), '', tag + ' ' + name);
      };
      assert.equal(await js(`getComputedStyle(document.querySelector('.screen')).paddingTop`), 10 + top + 'px', '安全区模拟未生效');
      await js('localStorage.clear()'); await cdp('Page.navigate', { url: base + '?seed=7' }); await sleep(600);
      await look('home'); await tap('[data-mode=solo]'); await look('hand'); await tap('.card'); await look('preview'); await tap('.slip'); await tap('[data-act=pv-close]'); await look('drafted');
      await tap('[data-act=ask]'); await look('confirm'); await tap('#confirm [data-act=lock]'); await tap('[data-act=open-votes]'); await settle(); await look('reveal'); await tap('[data-act=next]'); await look('submit');
      await tap('.zoom'); await look('big'); await tap('#pv-send'); await look('vote'); console.log('✓ ' + tag);
    }
    { // 首页按高度逐档看：有没有未完的局、有没有安全区，按钮都要在屏内，不纵向滚动
      const bad = [];
      for (const w of [320, 390]) for (const on of [0, 1]) for (const ins of [0, 1]) {
        await size(w, 900); await cdp('Emulation.setSafeAreaInsetsOverride', { insets: ins ? { top: 47, bottom: 34 } : {} }); await fresh(); await home(); if (on) { await tap('[data-mode=solo]'); await tap('[data-act=menu]'); await tap('[data-act=home]'); }
        for (let h = ins ? 640 : 553; h <= 940; h += 9) { tag = [w + 'x' + h, on ? '未完局' : '', ins ? '安全区' : ''].join(' '); await size(w, h); await sleep(40); try { await audit('home', true); } catch (e) { bad.push(e.message + e.actual); } }
      }
      await cdp('Emulation.setSafeAreaInsetsOverride', { insets: {} }); assert.equal(bad.join('\n'), ''); console.log('✓ 首页各档高度');
    }
    { // 离线缓存：关掉服务器后重新打开也能玩；发布新版后换新，旧版缓存清掉，别的项目的缓存不动
      tag = 'offline'; await size(390, 844); await cdp('Emulation.setSafeAreaInsetsOverride', { insets: {} });
      const go = async () => { await cdp('Page.navigate', { url: 'about:blank' }); await cdp('Page.navigate', { url: base + '?seed=7' }); await sleep(1200); }, port = server.address().port;
      const ready = () => js(`navigator.serviceWorker.ready.then(()=>caches.keys())`), close = () => new Promise((r) => { server.close(r); server.closeAllConnections(); });
      const version = () => js(`document.querySelector('script[src]').getAttribute('src').split('=')[1]`), now = Number(await version());
      await js(`localStorage.clear();caches.open('other-project')`); await go(); assert.deepEqual((await ready()).sort(), ['dream-mailbox-' + now, 'other-project']);
      const play = async () => { await tap('[data-mode=solo]'); await tap('.card'); await tap('.slip'); await tap('#pv-send'); await tap('#confirm [data-act=lock]'); await tap('[data-act=open-votes]'); await settle(); assert.equal(await count('.score tbody tr'), 4); await tap('[data-act=menu]'); assert.match(await js(`document.getElementById('menu').innerText`), /断网也能打开/); await audit('menu'); await tap('[data-act=menu-close]'); };
      await close(); await go(); await play(); await go(); assert.equal(await count('.score tbody tr'), 4, '断网重开后接着玩');
      release = (p, b) => (/index\.html$|sw\.js$/.test(p) ? String(b).replaceAll('?v=' + now, '?v=' + (now + 1)).replace('VERSION = ' + now, 'VERSION = ' + (now + 1)) : b);
      await new Promise((r) => server.listen(port, '127.0.0.1', r)); await go(); assert.equal(Number(await version()), now + 1, '联网时立刻用新版'); assert.equal(await count('.score tbody tr'), 4, '换版后存档仍在'); await sleep(1500);
      assert.deepEqual((await ready()).sort(), ['dream-mailbox-' + (now + 1), 'other-project']);
      await close(); await go(); assert.equal(Number(await version()), now + 1); assert.equal(await count('.score tbody tr'), 4);
      await new Promise((r) => server.listen(port, '127.0.0.1', r)); console.log('✓ 断网打开、续玩、换版');
    }
    assert.deepEqual(lost, [], '服务器收到无效请求');
    assert.equal(problems.join('\n'), '', '控制台');
    assert.deepEqual(requests.filter((u) => !u.startsWith(base) && !/^(data|blob):/.test(u)), [], '站外请求');
    console.log('✓ 控制台无报错，请求 ' + requests.length + ' 次且全部在本站子路径');
    if (shots) { // 图卡总览
      await cdp('Emulation.setDeviceMetricsOverride', { width: 1240, height: 1400, deviceScaleFactor: 1, mobile: false });
      await js(`document.body.innerHTML='<div style="display:grid;grid-template-columns:repeat(8,1fr);gap:6px;width:1240px">'+Dream.CARDS.map(c=>Dream.drawCard(c.id)).join('')+'</div>'`);
      fs.writeFileSync(path.join(shots, 'cards.png'), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64'));
    }
  } catch (e) { console.error(e); code = 1; }
  const gone = new Promise((r) => chrome.once('exit', r)); chrome.kill('SIGKILL'); await gone; server.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); process.exit(code);
})();
