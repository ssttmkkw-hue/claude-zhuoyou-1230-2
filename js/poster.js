/* 把一张图和一句话画成可以保存、分享的图片。全程在本机画布上完成，不联网，只有纪念卡和整本册子上写玩家的称呼。 */
(function (root) {
  'use strict';
  const D = (root.Dream = root.Dream || {});
  const W = 1080, H = 1350, SERIF = '"Songti SC","Noto Serif CJK SC","Source Han Serif SC",STSong,serif', SANS = 'system-ui,"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif';

  function picture(card) {
    return new Promise((ok, no) => {
      const img = new Image(); img.onload = () => ok(img); img.onerror = () => no(new Error('图没画出来'));
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(D.drawCard(card, false).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" '));
    });
  }
  // 先整句放一行，放不下就在逗号后折，再放不下按字折。width 量一段文字的宽度
  function wrap(text, width, max) {
    if (width(text) <= max) return [text];
    const out = [];
    for (const part of text.match(/[^，]*，|[^，]+/g)) {
      let row = '';
      for (const ch of part) { if (row && width(row + ch) > max && !/[，。？！、；：”’」）…]/.test(ch)) { out.push(row); row = ch; } else row += ch; }
      if (out.length && !out[out.length - 1].endsWith('，') && width(out[out.length - 1] + row) <= max) out[out.length - 1] += row; else out.push(row);
    }
    return out.map((x) => x.trim()).filter(Boolean);
  }
  // 夜色底上贴一张打齿的邮票，box 是边长。返回画布
  async function sheet(card, box, y) {
    const { cv, g } = night(H); stampAt(g, await picture(card), (W - box) / 2, y, box);
    return { cv, g };
  }
  function night(h) { const cv = document.createElement('canvas'); cv.width = W; cv.height = h; const g = cv.getContext('2d'); g.fillStyle = '#12283a'; g.fillRect(0, 0, W, h); return { cv, g }; }
  function stampAt(g, img, x, y, box) {
    const k = Math.min(1, box / 765), hole = 15 * k, n = Math.round(box / (45 * k)), rim = 44 * k;
    g.fillStyle = '#fbf3df'; g.fillRect(x, y, box, box);
    g.fillStyle = '#12283a'; // 四边打齿
    for (let i = 0; i <= n; i++) for (const [a, b] of [[x + i * box / n, y], [x + i * box / n, y + box], [x, y + i * box / n], [x + box, y + i * box / n]]) { g.beginPath(); g.arc(a, b, hole, 0, 7); g.fill(); }
    g.drawImage(img, x + rim, y + rim, box - 2 * rim, box - 2 * rim);
  }
  const seal = (g, x, y) => { g.fillStyle = '#c8402f'; g.fillRect(x, y, 44, 44); g.fillStyle = '#fff'; g.font = `700 28px ${SERIF}`; g.textAlign = 'center'; g.fillText('妙', x + 22, y + 23); };
  // 落款和日期，存成 PNG
  async function finish(cv, g, day, left) {
    g.fillStyle = '#a9c0c9'; g.font = `32px ${SANS}`; g.textAlign = 'left'; g.fillText('梦境投稿箱', left, cv.height - 81);
    if (day) { g.textAlign = 'right'; g.fillText(day.replace(/-/g, '.'), 990, cv.height - 81); }
    const blob = await new Promise((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('图没存成'))), 'image/png'));
    return { blob, src: cv.toDataURL('image/png') }; // 预览用 data 地址，长按才存得下来
  }
  async function poster(card, line, day) {
    const { cv, g } = await sheet(card, 900, 80);
    const text = `「${D.lineOf(line).text}」`; let size = 68, rows;
    do { size -= 4; g.font = `700 ${size}px ${SERIF}`; rows = wrap(text, (s) => g.measureText(s).width, W - 140); } while (rows.length > 2 && size > 44);
    g.fillStyle = '#fbf3df'; g.textAlign = 'center'; g.textBaseline = 'middle';
    rows.forEach((r, i) => g.fillText(r, W / 2, 1106 + (i - (rows.length - 1) / 2) * size * 1.35));
    seal(g, 90, 1246);
    return finish(cv, g, day, 152);
  }
  // 同图异梦的一页：一张图，四句话，每句一行，写得长就缩小。盖过章的一句前面有“妙”
  async function posterPage(p, day) {
    const { cv, g } = await sheet(p.card, 765, 60); g.textBaseline = 'middle';
    p.order.forEach((i, k) => {
      const text = `「${D.lineOf(p.lines[i]).text}」`, y = 890 + k * 90, gem = p.gem === i; let size = 46;
      do { size -= 2; g.font = `700 ${size}px ${SERIF}`; } while (g.measureText(text).width > 836 && size > 24);
      g.fillStyle = gem ? '#ffd27a' : '#fbf3df'; g.textAlign = 'left'; g.fillText(text, 154, y); if (gem) seal(g, 90, y - 23);
    });
    return finish(cv, g, day, 90);
  }
  // 默契纪念卡：上面是两个人，中间一两张图各写谁想到的，下面是那句话。x：{ title, sub, cards, caps, line, note }
  async function posterPair(x, day) {
    const { cv, g } = night(H), one = x.cards.length === 1, box = one ? 560 : 440, top = one ? 236 : 272, art = await Promise.all(x.cards.map(picture));
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fbf3df'; g.font = `700 64px ${SERIF}`; g.fillText(x.title, W / 2, 110);
    g.fillStyle = '#ffd27a'; g.font = `36px ${SANS}`; g.fillText(x.sub, W / 2, 186);
    art.forEach((img, i) => { const left = one ? (W - box) / 2 : 80 + i * 480; stampAt(g, img, left, top, box); g.fillStyle = '#fbf3df'; g.font = `38px ${SANS}`; g.fillText(x.caps[i], left + box / 2, top + box + 52); });
    const text = `「${D.lineOf(x.line).text}」`; let size = 68, rows;
    do { size -= 4; g.font = `700 ${size}px ${SERIF}`; rows = wrap(text, (s) => g.measureText(s).width, W - 140); } while (rows.length > 2 && size > 44);
    g.fillStyle = '#fbf3df'; rows.forEach((r, i) => g.fillText(r, W / 2, 980 + (i - (rows.length - 1) / 2) * size * 1.35));
    g.fillStyle = '#a9c0c9'; g.font = `34px ${SANS}`; g.fillText(x.note, W / 2, 1130);
    return finish(cv, g, day, 90);
  }
  // 最多两行，不丢字：先缩小字号，逗号太多还是放不下就不管逗号，按宽度折
  function twoRows(g, text, max) {
    const wide = (s) => g.measureText(s).width; let size = 38, rows;
    do { size -= 2; g.font = `700 ${size}px ${SERIF}`; rows = wrap(text, wide, max); } while (rows.length > 2 && size > 28);
    if (rows.length > 2) { const ch = Array.from(text), half = Math.ceil(ch.length / 2); size = 38; rows = [ch.slice(0, half).join(''), ch.slice(half).join('')]; do { size -= 2; g.font = `700 ${size}px ${SERIF}`; } while (Math.max(...rows.map(wide)) > max && size > 20); }
    return rows;
  }
  // 整本册子：三张图从上往下排，右边是各人写的。names 按座位
  async function posterBook(pages, names, day) {
    const top = 200, step = 600, { cv, g } = night(top + pages.length * step + 120), art = await Promise.all(pages.map((p) => picture(p.card)));
    g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = '#fbf3df'; g.font = `700 64px ${SERIF}`; g.fillText('同一张图，各有各的梦', 80, 112);
    pages.forEach((p, k) => {
      const y = top + k * step; stampAt(g, art[k], 70, y, 470);
      p.order.forEach((i, r) => {
        const at = y + 14 + r * 138, gem = p.gem === i; g.textAlign = 'left'; g.fillStyle = gem ? '#ffd27a' : '#a9c0c9'; g.font = `26px ${SANS}`; g.fillText(names[i] + (gem ? '，最妙' : ''), 580, at);
        g.fillStyle = gem ? '#ffd27a' : '#fbf3df'; twoRows(g, D.lineOf(p.lines[i]).text, 430).forEach((t, n) => g.fillText(t, 580, at + 38 + n * 42));
      });
    });
    return finish(cv, g, day, 80);
  }
  D.wrap = wrap; D.poster = poster; D.posterPage = posterPage; D.posterPair = posterPair; D.posterBook = posterBook;
})(typeof window !== 'undefined' ? window : globalThis);
