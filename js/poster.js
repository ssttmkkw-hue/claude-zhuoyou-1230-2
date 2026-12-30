/* 把一张图和一句话画成可以保存、分享的图片。全程在本机画布上完成，不联网，也不带玩家称呼。 */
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
    const img = await picture(card), cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d'), x = (W - box) / 2, hole = 15, n = Math.round(box / 45);
    g.fillStyle = '#12283a'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#fbf3df'; g.fillRect(x, y, box, box);
    g.fillStyle = '#12283a'; // 四边打齿
    for (let i = 0; i <= n; i++) for (const [a, b] of [[x + i * box / n, y], [x + i * box / n, y + box], [x, y + i * box / n], [x + box, y + i * box / n]]) { g.beginPath(); g.arc(a, b, hole, 0, 7); g.fill(); }
    g.drawImage(img, x + 44, y + 44, box - 88, box - 88);
    return { cv, g };
  }
  const seal = (g, x, y) => { g.fillStyle = '#c8402f'; g.fillRect(x, y, 44, 44); g.fillStyle = '#fff'; g.font = `700 28px ${SERIF}`; g.textAlign = 'center'; g.fillText('妙', x + 22, y + 23); };
  // 落款和日期，存成 PNG
  async function finish(cv, g, day, left) {
    g.fillStyle = '#a9c0c9'; g.font = `32px ${SANS}`; g.textAlign = 'left'; g.fillText('梦境投稿箱', left, 1269);
    if (day) { g.textAlign = 'right'; g.fillText(day.replace(/-/g, '.'), 990, 1269); }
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
  D.wrap = wrap; D.poster = poster; D.posterPage = posterPage;
})(typeof window !== 'undefined' ? window : globalThis);
