// ============================================================
// 浏览器冒烟测试:puppeteer-core + 本机 Chrome(swiftshader 软渲染)
// 覆盖:引导建库 / 六个页面无报错 / WebGL 着色器编译 / 预览渲染非空
// 用法:先 `npm run dev`(或让本脚本自动拉起,见同目录 README)
// ============================================================

import puppeteer from 'puppeteer-core';

const BASE = process.env.SMOKE_BASE ?? 'http://localhost:5179';
const EXE =
  process.env.CHROME_EXE ??
  'C:/Program Files/Google/Chrome/Application/chrome.exe';

const errors = [];
const warnings = [];

const browser = await puppeteer.launch({
  executablePath: EXE,
  headless: 'new',
  args: [
    '--no-sandbox',
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--window-size=1680,1050',
  ],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1680, height: 1050 });
  page.on('console', (msg) => {
    const text = msg.text();
    if (msg.type() === 'error') errors.push(text);
    if (msg.type() === 'warning') warnings.push(text);
  });
  page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message} || STACK: ${(e.stack || '').split('\n').slice(0, 5).join(' / ')}`));

  await page.goto(BASE, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 2500));

  // 1. IndexedDB 种子数据
  const counts = await page.evaluate(async () => {
    const open = (name) =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('cabin-moodlight-studio');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    const db = await open();
    const count = (store) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(store);
        const req = tx.objectStore(store).count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    const out = {};
    for (const s of ['aircraft', 'seatSpecs', 'layouts', 'luminaires', 'scenarios']) {
      out[s] = await count(s);
    }
    return out;
  });
  console.log('IndexedDB counts:', JSON.stringify(counts));

  const tab = async (name) => {
    const links = await page.$$('nav.tabs a');
    const labels = await Promise.all(links.map((l) => l.evaluate((el) => el.textContent)));
    const idx = labels.indexOf(name);
    if (idx < 0) throw new Error(`找不到页签 ${name}`);
    await links[idx].click();
    await new Promise((r) => setTimeout(r, 900));
  };

  // 2. 逐页巡检
  for (const name of ['机型', '客舱布局', '灯具', '情景编排', '照度报告']) {
    await tab(name);
    const bodyLen = await page.evaluate(() => document.querySelector('main')?.innerHTML.length ?? 0);
    console.log(`页 ${name}: main 内容 ${bodyLen} 字节`);
  }

  // 3. 报告页内容检查
  await page.screenshot({ path: 'dist-test/shots/report.png' });
  const reportText = await page.evaluate(() => document.querySelector('main').innerText);
  console.log('报告含达标判定:', reportText.includes('达标'), '· 含 lux:', reportText.includes('lux'));

  // 4. 情景页:关键帧圆点
  await tab('情景编排');
  const kfCount = await page.$$eval('.kf-dot', (els) => els.length);
  console.log('时间轴关键帧点数:', kfCount);
  await page.screenshot({ path: 'dist-test/shots/scenario.png' });

  // 5. 预览页:WebGL
  await tab('客舱预览');
  await page.waitForSelector('canvas', { timeout: 8000 });
  await new Promise((r) => setTimeout(r, 2000));
  await page.screenshot({ path: 'dist-test/shots/preview-overview.png' });

  // canvas 像素非空检查(连续两帧后 readPixels)
  const pixelStats = await page.evaluate(async () => {
    const canvas = document.querySelector('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    return await new Promise((resolve) => {
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const w = 64;
          const h = 64;
          const px = new Uint8Array(w * h * 4);
          gl.readPixels(
            Math.floor(canvas.width / 2 - w / 2),
            Math.floor(canvas.height / 2 - h / 2),
            w,
            h,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            px,
          );
          let sum = 0;
          let nonZero = 0;
          for (let i = 0; i < px.length; i += 4) {
            const lum = px[i] + px[i + 1] + px[i + 2];
            sum += lum;
            if (lum > 12) nonZero++;
          }
          resolve({ nonZeroRatio: nonZero / (w * h), meanRgb: sum / (w * h * 3), canvasSize: [canvas.width, canvas.height] });
        }),
      );
    });
  });
  console.log('WebGL 像素统计:', JSON.stringify(pixelStats));

  // 6. 拖到睡眠段(t=350)
  await page.evaluate(() => {
    const input = document.querySelector('.transport input[type="range"], main input[type="range"]');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, '350');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await new Promise((r) => setTimeout(r, 800));
  await page.screenshot({ path: 'dist-test/shots/preview-sleep.png' });

  // 7. 座位第一人称视角(侧栏"视角"卡片内的 select)
  const seatSelect = await page.$('.side-panel .card:nth-child(2) select');
  const seatValue = await seatSelect.evaluate((el) => el.options[3].value);
  await seatSelect.select(seatValue);
  await new Promise((r) => setTimeout(r, 1200));
  await page.screenshot({ path: 'dist-test/shots/preview-seat.png' });
  const eyeInfo = await page.evaluate(() => document.querySelector('.hud').innerText);

  // 8. 切到 B777 再回预览,验证重建
  await page.select('.topbar select', 'ac-b777');
  await new Promise((r) => setTimeout(r, 1000));
  await tab('客舱预览');
  await new Promise((r) => setTimeout(r, 2000));
  await page.screenshot({ path: 'dist-test/shots/preview-b777.png' });
  const b777Seats = await page.$$eval('.side-panel select option', (els) => els.length);
  console.log('B777 视角下拉项(含全景):', b777Seats);

  console.log('\n--- console warnings ---');
  console.log(warnings.slice(0, 8).join('\n') || '(无)');
  console.log('\n--- console errors ---');
  const realErrors = errors.filter((e) => !/favicon|GPU|SwiftShader|swiftshader|GroupMarker/.test(e));
  console.log(realErrors.join('\n') || '(无)');

  if (pixelStats.nonZeroRatio < 0.2) {
    console.error('渲染画面几乎全黑,疑似着色器问题');
    process.exit(2);
  }
  if (realErrors.length) process.exit(3);
  if (kfCount < 10) process.exit(4);
  console.log('\n浏览器冒烟测试通过 ✅');
} finally {
  await browser.close();
}
