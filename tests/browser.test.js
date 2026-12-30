// 运行：node tests/browser.test.js [截图目录]。需要 Node 22+ 与本机 Chrome（可用 CHROME 指定路径），无第三方依赖。
// 起一个本地静态服务器，把仓库挂在 /dream/ 子路径下，用真实触摸事件走完整局：出题、交图、投票、揭晓、总分、重开。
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
        const page=!top.matches('dialog'),long=page&&document.querySelector('.stick');
        if(page&&!long&&document.documentElement.scrollHeight>innerHeight+1)out.push('纵向滚动 '+document.documentElement.scrollHeight);
        for(const b of top.querySelectorAll('button:not([hidden]),summary')){if(long&&!b.closest('.stick'))b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect(),n=(b.dataset.act||'summary')+':'+b.textContent.trim();
          if(r.width<44||r.height<44)out.push('小热区 '+n+' '+r.width+'x'+r.height);
          if(b.classList.contains('slip'))continue;
          if(r.left<0||r.right>innerWidth||r.top<0||r.bottom>innerHeight)out.push('越界 '+n);
          const h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);if(!b.contains(h))out.push('被遮挡 '+n)}
        if(document.documentElement.scrollWidth>innerWidth)out.push('横向滚动');
        const l=document.getElementById('pv-lines');if(document.getElementById('preview').open&&(l.clientHeight<(l.querySelector('.slip')?100:30)||(!l.querySelector('.slip')&&l.scrollHeight>l.clientHeight+1)))out.push('句条过矮 '+l.clientHeight);
        if(long)scrollTo(0,0);return out})()`);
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
      assert.equal(await js(`!!document.querySelector('[data-act=open-votes]')`), false);
      await audit('confirm');
      await tap('[data-act=cf-close]'); assert.equal(await open('preview'), true, '再想想回到大图');
      await tap('#pv-send'); await twice('#confirm [data-act=lock]');
      assert.equal(await js(`document.querySelectorAll('dialog[open]').length`), 0);
      const has = (sel) => js(`!!document.querySelector(${JSON.stringify(sel)})`);
      const count = (sel) => js(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
      assert.equal(await has('[data-act=open-votes]'), true, '双击确认不应误点下一屏');

      // 揭晓前的牌面：去掉编号、替代文本、图形和“你的图”后，四张按钮必须完全一样，页面文字不出现作者
      const sealed = async () => assert.equal(await js(`(()=>{const f=[...document.querySelectorAll('.card')].map(c=>{c=c.cloneNode(true);c.querySelectorAll('svg,.own').forEach(e=>e.remove());c.querySelector('.no').textContent='';c.removeAttribute('data-i');c.removeAttribute('aria-label');return c.outerHTML});return new Set(f).size})()`), 1, '牌面来源泄漏');
      // 从揭晓页文字重新独立算一遍分，与表格逐格核对
      let totals = [0, 0, 0, 0];
      const NAMES = ['你', '阿灯', '小潮', '石头'];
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
        const why = await js(`[...document.querySelectorAll('.why li')].map(e=>e.textContent)`);
        assert.equal(why.length, wrong.length);
        for (const x of wrong) { const t = why.find((y) => y.includes(' ' + x.name)); assert(t && (t.includes(x.no + ' 号') || t.includes('哪张都对不上')), JSON.stringify([x, why])); }
        assert.doesNotMatch(why.join(), /undefined|「」|null/); if (w === 390) console.log('  ' + why.join(' / '));
      };
      await sealed(); await audit('watch');
      await tap('.card[data-i="2"]'); assert.equal(await js(`getComputedStyle(document.getElementById('pv-send')).display`), 'none', '出题人不能投票'); await tap('[data-act=pv-close]');
      await twice('[data-act=open-votes]'); assert.equal(await open('preview'), false); await sleep(1500);
      await audit('reveal-1'); await checkReveal(0);
      if (shots) { await js(`scrollTo(0,1e5)`); fs.writeFileSync(path.join(shots, tag + '-reveal-end.png'), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64')); }

      const enter = async (sel) => { await js(`document.querySelector(${JSON.stringify(sel)}).focus()`); await key('Enter', 13); };
      for (let r = 2; r <= 4; r++) {
        await twice('[data-act=next]'); assert.equal(await open('preview'), false, '双击下一轮不应误开图');
        assert.equal(await count('.card'), 5 - r);
        assert.equal((await js(`document.querySelector('.seats').textContent`)).match(/已交/g).length, 2, '机器已先暗交');
        await audit('submit-' + r);
        const go = w === 320 && r === 3 ? enter : tap; // 窄屏第 3 轮全程键盘
        await go('.card'); await audit('submit-big-' + r);
        await go('#pv-send'); assert.equal(await open('confirm'), true);
        if (r === 2) { // 取消再改选
          await tap('[data-act=cf-close]'); await tap('[data-act=pv-close]'); assert.equal(await count('.card.picked'), 1); await audit('submit-draft');
          await tap('[data-act=clear]'); assert.equal(await count('.card.picked'), 0); assert.equal(await count('.card'), 3);
          await tap('.card[data-i="1"]'); await tap('#pv-send');
        }
        await go('#confirm [data-act=lock]');
        assert.equal(await count('.card'), 4); await sealed(); assert.equal((await js(`document.querySelector('.seats').textContent`)).match(/已投/g).length, 2); await audit('vote-' + r);
        const own = await js(`[...document.querySelectorAll('.card')].findIndex(c=>c.querySelector('.own'))`);
        await go(`.card[data-i="${own}"]`); assert.equal(await js(`document.getElementById('pv-send').disabled`), true, '不能自投');
        await go('[data-act=pv-next]'); await audit('vote-big-' + r);
        await go('#pv-send'); await audit('vote-confirm-' + r);
        const pick = (own + 1) % 4 + 1;
        assert.match(await js(`document.getElementById('cf-title').textContent`), new RegExp(`${pick} 号`));
        if (go === tap) await twice('#confirm [data-act=lock]'); else await go('#confirm [data-act=lock]');
        await sleep(1500); await audit('reveal-' + r); await checkReveal(r - 1);
        assert.match(await js(`document.querySelectorAll('.card')[${pick - 1}].getAttribute('aria-label')`), /得票：你/);
      }
      await twice('[data-act=next]'); assert.equal(await count('details'), 4);
      assert.deepEqual((await js(`[...document.querySelectorAll('.rank strong')].map(e=>parseInt(e.textContent))`)), totals.slice().sort((a, b) => b - a));
      await tap('summary'); await audit('over');
      await tap('[data-act=again]');
      assert.equal(await js(`[...document.querySelectorAll('.card')].map(c=>c.getAttribute('aria-label')).join()`), hand, '同牌重玩');
      assert.match(await js(`document.querySelector('.seats').textContent`), /0 分.*0 分.*0 分.*0 分/, '重开清零');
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
