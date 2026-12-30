// 运行：node tests/browser.test.js [截图目录]。需要 Node 22+ 与本机 Chrome（可用 CHROME 指定路径），无第三方依赖。
// 起一个本地静态服务器，把仓库挂在 /dream/ 子路径下，用真实触摸事件走完第 1 轮流程。
'use strict';
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { spawn } = require('child_process');
const root = path.join(__dirname, '..'), shots = process.argv[2];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const server = http.createServer((q, s) => {
    let p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    if (!p.startsWith('/dream/')) { s.writeHead(404); return s.end(); }
    p = path.join(root, p.slice(7) || 'index.html');
    if (!p.startsWith(root) || !fs.existsSync(p)) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' }); s.end(fs.readFileSync(p));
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
    let id = 0; const wait = new Map(), problems = [], requests = [];
    ws.onmessage = (m) => {
      m = JSON.parse(m.data);
      if (m.id) { wait.get(m.id)(m); wait.delete(m.id); return; }
      if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description);
      if (m.method === 'Runtime.consoleAPICalled' || m.method === 'Log.entryAdded') problems.push(JSON.stringify(m.params));
      if (m.method === 'Network.requestWillBeSent') requests.push(m.params.request.url);
    };
    const cdp = (method, params = {}) => new Promise((r, j) => { wait.set(++id, (m) => (m.error ? j(new Error(method + m.error.message)) : r(m.result))); ws.send(JSON.stringify({ id, method, params })); });
    const js = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(expression + '\n' + r.exceptionDetails.exception.description); return r.result.value; };
    for (const d of ['Page', 'Runtime', 'Log', 'Network']) await cdp(d + '.enable');

    const at = (sel) => js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    const touch = async (p) => { await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] }); await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
    const tap = async (sel) => { await touch(await at(sel)); await sleep(400); };
    const twice = async (sel) => { const p = await at(sel); await touch(p); await sleep(60); await touch(p); await sleep(400); };
    const key = async (k, c) => { for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: c, ...(k === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) }); await sleep(400); };
    const open = (d) => js(`document.getElementById('${d}').open`);
    let tag = '';
    // 可达性：可见按钮 ≥44×44、在视口内（句条可滚动）、无重叠遮挡、无横向溢出
    const audit = async (name) => {
      const bad = await js(`(()=>{const top=[...document.querySelectorAll('dialog[open]')].pop()||document.getElementById('app');const out=[];
        for(const b of top.querySelectorAll('button')){const r=b.getBoundingClientRect(),n=b.dataset.act+':'+b.textContent.trim();
          if(r.width<44||r.height<44)out.push('小热区 '+n+' '+r.width+'x'+r.height);
          if(b.classList.contains('slip'))continue;
          if(r.left<0||r.right>innerWidth||r.top<0||r.bottom>innerHeight)out.push('越界 '+n);
          const h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);if(!b.contains(h))out.push('被遮挡 '+n)}
        if(document.documentElement.scrollWidth>innerWidth)out.push('横向滚动');
        const l=document.getElementById('pv-lines');if(document.getElementById('preview').open&&l.clientHeight<100)out.push('句条过矮 '+l.clientHeight);
        return out})()`);
      assert.equal(bad.join('；'), '', tag + ' ' + name);
      if (shots) { fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(path.join(shots, `${tag}-${name}.png`), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64')); }
    };

    for (const [w, h] of [[320, 568], [390, 844], [430, 932]]) {
      tag = w + 'x' + h;
      await cdp('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
      await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
      await cdp('Page.navigate', { url: base + '?seed=7' }); await sleep(700);
      await cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); // 载入后断网
      await audit('home');
      await twice('[data-act=start]'); assert.equal(await open('preview'), false, '双击开始不应误开图');
      await audit('hand');
      assert.equal(await js(`document.querySelectorAll('.card').length`), 4);
      const hand = await js(`[...document.querySelectorAll('.card')].map(c=>c.getAttribute('aria-label')).join()`);

      await twice('.card[data-i="1"]'); // 第二下落在大图层，应被忽略
      assert.equal(await open('preview'), true);
      assert.equal(await js(`document.querySelectorAll('.slip').length`), 6);
      assert.equal(await js(`document.querySelectorAll('.slip[aria-pressed=true]').length`), 0, '双击开图不应误选句');
      assert.equal(await js(`document.getElementById('pv-send').disabled`), true);
      await audit('preview');
      for (let i = 0; i < 9; i++) await touch(await at('[data-act=pv-next]'));
      await sleep(400);
      assert.match(await js(`document.getElementById('pv-title').textContent`), /第 3 张/);
      await twice('.slip:last-child');
      assert.equal(await js(`document.querySelector('.slip:last-child').getAttribute('aria-pressed')`), 'true', '双击句子不应选中又取消');
      await audit('picked');
      await tap('.slip:last-child'); assert.equal(await js(`document.getElementById('pv-send').disabled`), true, '再点一次取消');
      await tap('.slip:nth-child(2)');
      const text = await js(`document.querySelector('.slip:nth-child(2) span').textContent`);
      await tap('[data-act=pv-next]'); assert.equal(await js(`document.getElementById('pv-send').disabled`), true, '翻到别的图时不能直接投');
      await key('Escape', 27); assert.equal(await open('preview'), false);
      assert.equal(await js(`document.querySelectorAll('.card.picked').length`), 1);
      assert.equal(await js(`document.querySelector('.draft .q').textContent`), `「${text}」`);
      assert.equal(await js(`document.activeElement.dataset.i`), '3', '焦点回到刚看的牌');
      await audit('drafted');

      await tap('[data-act=clear]'); assert.equal(await js(`document.querySelector('[data-act=ask].main').disabled`), true);
      assert.equal(await js(`[...document.querySelectorAll('.card')].map(c=>c.getAttribute('aria-label')).join()`), hand, '取消后手牌不变');
      await tap('.card[data-i="0"]'); await tap('.slip:nth-child(1)');
      await twice('#pv-send'); assert.equal(await open('confirm'), true, '双击投稿停在确认层');
      assert.equal(await js(`!!document.querySelector('.telegram')`), false);
      await audit('confirm');
      await tap('[data-act=cf-close]'); assert.equal(await open('preview'), true, '再想想回到大图');
      await tap('#pv-send'); await twice('#confirm [data-act=lock]');
      assert.equal(await js(`document.querySelectorAll('dialog[open]').length`), 0);
      assert.equal(await js(`!!document.querySelector('.telegram')`), true, '双击确认不应误点下一屏');
      await audit('locked');

      await tap('[data-act=again]');
      assert.equal(await js(`[...document.querySelectorAll('.card')].map(c=>c.getAttribute('aria-label')).join()`), hand, '同一手重选');
      if (w === 320) { // 纯键盘走一遍
        await js(`document.querySelector('.card').focus()`); await key('Enter', 13); assert.equal(await open('preview'), true);
        await js(`document.querySelector('.slip').focus()`); await key('Enter', 13);
        await js(`document.getElementById('pv-send').focus()`); await key('Enter', 13);
        assert.equal(await js(`document.activeElement.dataset.act`), 'cf-close', '默认焦点在再想想');
        await js(`document.querySelector('#confirm [data-act=lock]').focus()`); await key('Enter', 13);
        assert.equal(await js(`!!document.querySelector('.telegram')`), true);
      }
      console.log('✓ ' + tag);
    }
    assert.deepEqual(problems, [], '控制台');
    assert.deepEqual(requests.filter((u) => !u.startsWith(base) && !u.startsWith('data:')), [], '站外请求');
    console.log('✓ 控制台无报错，请求 ' + requests.length + ' 次且全部在本站子路径');
    if (shots) { // 图卡总览
      await cdp('Emulation.setDeviceMetricsOverride', { width: 1240, height: 1240, deviceScaleFactor: 1, mobile: false });
      await js(`document.body.innerHTML='<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;width:1240px">'+Dream.CARDS.map(c=>Dream.drawCard(c.id)).join('')+'</div>'`);
      fs.writeFileSync(path.join(shots, 'cards.png'), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64'));
    }
  } catch (e) { console.error(e); code = 1; }
  const gone = new Promise((r) => chrome.once('exit', r)); chrome.kill(); await gone; server.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); process.exit(code);
})();
