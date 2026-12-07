// 闪烁专项检测（在页面内用 WebGL readPixels 逐帧采样，零依赖）
// A) 静止画面逐帧差  B) 换站过程  C) 侧栏开合  D) 缩放
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';

const FILE = 'file:///' + path.resolve('广西3D旅行导览地图.html').replace(/\\/g, '/');
const OUT = 'test_out';
fs.mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-angle=d3d11', '--enable-gpu', '--hide-scrollbars'],
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
await page.setViewport({ width: 1440, height: 860, deviceScaleFactor: 1 });
await page.goto(FILE, { waitUntil: 'load', timeout: 120000 });
await new Promise((r) => setTimeout(r, 2500));

// 注入采样器：抓一帧画布内容，返回亮度统计 + 缩略指纹
await page.evaluate(() => {
  const g = window.__gx;
  const gl = g.renderer.getContext();
  const W = 160, H = 100;
  const off = document.createElement('canvas');
  off.width = W; off.height = H;
  const ctx = off.getContext('2d', { willReadFrequently: true });
  window.__grab = () => {
    // 必须在本帧渲染后立刻读，这里用 drawImage 抓 WebGL canvas
    ctx.drawImage(g.renderer.domElement, 0, 0, W, H);
    const d = ctx.getImageData(0, 0, W, H).data;
    let sum = 0, dark = 0, n = 0;
    const fp = new Uint8Array(W * H);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) {
      const l = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
      sum += l; if (l < 10) dark++; n++;
      fp[j] = l;
    }
    return { mean: sum / n, dark: dark / n, fp: Array.from(fp) };
  };
  window.__diff = (a, b) => {
    let s = 0, big = 0;
    for (let i = 0; i < a.fp.length; i++) {
      const d = Math.abs(a.fp[i] - b.fp[i]);
      s += d; if (d > 40) big++;
    }
    return { mean: s / a.fp.length, big: big / a.fp.length };
  };
  // 逐帧抓取 N 帧，期间按计划触发动作
  window.__capture = async (n, every, plan) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      const f = window.__grab();
      out.push({ mean: f.mean, dark: f.dark });
      if (plan && plan[i]) plan[i]();
      if (every) await new Promise((r) => setTimeout(r, every));
    }
    return out;
  };
});

const res = {};

// ---- A. 静止画面：镜头不动，只有海面波纹 ----
await page.evaluate(() => { window.__gx.goTo('detian'); });
await new Promise((r) => setTimeout(r, 3000));
const still = await page.evaluate(async () => {
  const fr = [];
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => requestAnimationFrame(r));
    fr.push(window.__grab());
  }
  const ds = [];
  for (let i = 1; i < fr.length; i++) ds.push(window.__diff(fr[i - 1], fr[i]));
  const means = fr.map((f) => f.mean);
  return {
    meanLuma: +fr[0].mean.toFixed(2),
    darkRatio: +fr[0].dark.toFixed(4),
    maxFrameDiff: +Math.max(...ds.map((d) => d.mean)).toFixed(3),
    maxBigRatio: +Math.max(...ds.map((d) => d.big)).toFixed(5),
    lumaSpread: +(Math.max(...means) - Math.min(...means)).toFixed(3),
  };
});
res.still = still;

// ---- B. 换站过程 ----
const trans = await page.evaluate(async () => {
  const fr = [];
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => requestAnimationFrame(r));
    if (i === 3) window.__gx.goTo('weizhou');
    fr.push(window.__grab());
  }
  const means = fr.map((f) => f.mean);
  let maxJump = 0;
  for (let i = 1; i < means.length; i++) maxJump = Math.max(maxJump, Math.abs(means[i] - means[i - 1]));
  return {
    minLuma: +Math.min(...means).toFixed(2),
    maxLuma: +Math.max(...means).toFixed(2),
    maxJump: +maxJump.toFixed(2),
    blankFrames: fr.filter((f) => f.dark > 0.6).length,
    darkMax: +Math.max(...fr.map((f) => f.dark)).toFixed(4),
  };
});
res.transition = trans;

// ---- C. 侧栏开合 ----
const sb = await page.evaluate(async () => {
  const fr = [];
  const sizes = [];
  const c = window.__gx.renderer.domElement;
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => requestAnimationFrame(r));
    if (i === 3) window.__gx.setSidebar(true);
    if (i === 45) window.__gx.setSidebar(false);
    fr.push(window.__grab());
    sizes.push(c.width + 'x' + c.height);
  }
  const means = fr.map((f) => f.mean);
  let maxJump = 0;
  for (let i = 1; i < means.length; i++) maxJump = Math.max(maxJump, Math.abs(means[i] - means[i - 1]));
  return {
    minLuma: +Math.min(...means).toFixed(2),
    maxLuma: +Math.max(...means).toFixed(2),
    maxJump: +maxJump.toFixed(2),
    blankFrames: fr.filter((f) => f.dark > 0.6).length,
    uniqueSizes: [...new Set(sizes)],
  };
});
res.sidebar = sb;

// ---- D. 缩放 ----
const zoom = await page.evaluate(async () => {
  const fr = [];
  for (let i = 0; i < 80; i++) {
    await new Promise((r) => requestAnimationFrame(r));
    if (i === 5) window.__gx.ctrl.tDist *= 0.6;
    if (i === 40) window.__gx.ctrl.tDist *= 1.6;
    fr.push(window.__grab());
  }
  const means = fr.map((f) => f.mean);
  let maxJump = 0;
  for (let i = 1; i < means.length; i++) maxJump = Math.max(maxJump, Math.abs(means[i] - means[i - 1]));
  return {
    minLuma: +Math.min(...means).toFixed(2),
    maxLuma: +Math.max(...means).toFixed(2),
    maxJump: +maxJump.toFixed(2),
    blankFrames: fr.filter((f) => f.dark > 0.6).length,
  };
});
res.zoom = zoom;

// ---- E. 自动导览连续跑 3 站，抓全过程的空白帧 ----
const tourRun = await page.evaluate(async () => {
  window.__gx.startTour();
  const fr = [];
  for (let i = 0; i < 420; i++) {
    await new Promise((r) => requestAnimationFrame(r));
    if (i % 140 === 139) window.__gx.stepTour(1);
    fr.push(window.__grab());
  }
  window.__gx.stopTour('user');
  const means = fr.map((f) => f.mean);
  let maxJump = 0;
  for (let i = 1; i < means.length; i++) maxJump = Math.max(maxJump, Math.abs(means[i] - means[i - 1]));
  return {
    frames: fr.length,
    minLuma: +Math.min(...means).toFixed(2),
    maxLuma: +Math.max(...means).toFixed(2),
    maxJump: +maxJump.toFixed(2),
    blankFrames: fr.filter((f) => f.dark > 0.6).length,
  };
});
res.tourRun = tourRun;
res.errors = errors;

res.verdict = {
  stillStable: still.maxBigRatio < 0.03 && still.lumaSpread < 1.5,
  noBlankOnTransition: trans.blankFrames === 0,
  noBlankOnSidebar: sb.blankFrames === 0,
  noBlankOnZoom: zoom.blankFrames === 0,
  noBlankOnTour: tourRun.blankFrames === 0,
  noLumaSpike: trans.maxJump < 15 && sb.maxJump < 15 && zoom.maxJump < 15 && tourRun.maxJump < 15,
};
console.log(JSON.stringify(res, null, 1));
fs.writeFileSync(`${OUT}/flicker.json`, JSON.stringify(res, null, 1));
await browser.close();
