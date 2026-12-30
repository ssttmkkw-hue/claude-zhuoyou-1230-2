/* 音效：全部现场合成，没有音频文件。第一次点按后才建立音频，关掉后不再发声；建不起来就安静地玩。 */
(function (root) {
  'use strict';
  const D = (root.Dream = root.Dream || {}), KEY = 'dream-mailbox-sound';
  let on = true, ctx = null, out = null;
  try { on = localStorage.getItem(KEY) !== 'off'; } catch (e) { /* 用默认 */ }

  function ready() {
    const A = root.AudioContext || root.webkitAudioContext; if (!A) return false;
    if (!ctx) { ctx = new A(); out = ctx.createGain(); out.gain.value = 0.5; out.connect(ctx.destination); }
    if (ctx.state !== 'running') Promise.resolve(ctx.resume()).catch(() => {}); // 切到后台或来电后要重新唤醒
    return true;
  }
  // 一个音：at 秒后开始，从 f 滑到 to，len 秒内渐弱
  function tone(at, f, len, vol, type, to) {
    const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + len + 0.02);
  }
  // 纸张摩擦：一小段滤过的噪声
  function paper(at, len, vol, freq) {
    const n = Math.floor(ctx.sampleRate * len), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0), t = ctx.currentTime + at;
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / n);
    const s = ctx.createBufferSource(), q = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = b; q.type = 'bandpass'; q.frequency.value = freq; g.gain.value = vol; s.connect(q); q.connect(g); g.connect(out); s.start(t);
  }
  const bell = (at, f, vol) => { tone(at, f, 0.7, vol); tone(at, f * 2.76, 0.25, vol * 0.25); };
  const SOUNDS = {
    send() { paper(0, 0.2, 0.5, 2600); tone(0.13, 150, 0.14, 0.4, 'sine', 70); },                         // 信滑进邮筒，咚一声
    votes(x) { x.forEach((at, i) => tone(at, 520 + i * 90, 0.12, 0.22, 'triangle')); },                  // 每亮一票响一下，时间与动画一致
    answer() { paper(0, 0.16, 0.3, 1800); bell(0.18, 784, 0.25); },
    good() { [523, 659, 784, 1047].forEach((f, i) => bell(i * 0.09, f, 0.2)); },
    plain() { bell(0, 440, 0.16); bell(0.14, 392, 0.16); },
    seal() { tone(0, 190, 0.12, 0.5, 'sine', 80); paper(0, 0.05, 0.4, 900); },
    over() { [392, 523, 659, 784, 1047].forEach((f, i) => bell(i * 0.13, f, 0.2)); }
  };
  D.sound = {
    on: () => on,
    set(x) { on = !!x; try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) { /* 只管这一次 */ } },
    play(name, x) { if (!on || document.hidden) return; try { if (ready()) SOUNDS[name](x); } catch (e) { /* 放不出声不影响游戏 */ } }
  };
})(typeof window !== 'undefined' ? window : globalThis);
