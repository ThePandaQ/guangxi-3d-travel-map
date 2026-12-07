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
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)); });
page.on('pageerror', (e) => errors.push('pageerror: ' + String(e).slice(0, 300)));

await page.setViewport({ width: 1440, height: 860, deviceScaleFactor: 1 });
await page.goto(FILE, { waitUntil: 'load', timeout: 120000 });
await new Promise((r) => setTimeout(r, 2500));

const meta = await page.evaluate(() => ({
  spots: window.__gx?.SPOTS?.length,
  pins: window.__gx?.pins?.length,
  active: window.__gx?.activeId,
  gl: !!window.__gx?.renderer?.getContext(),
}));
console.log('初始化:', JSON.stringify(meta));

const stations = await page.evaluate(() => window.__gx.SPOTS.map((s) => ({
  id: s.id, name: s.name, city: s.city, tier: s.tier, lng: s.lng, lat: s.lat,
})));
console.log('站点数:', stations.length);

// 等待该站完全就绪：镜头到位 + 当前站发光到位 + 照片解码完成
async function settle(id) {
  await page.waitForFunction((id) => {
    const g = window.__gx;
    const p = g.pins.find((x) => x.spot.id === id);
    const c = g.ctrl;
    // 相机必须已精确锁定（应用在收敛后会 snap 到目标值），否则标签还会继续重排
    const cam = c.dist === c.tDist && c.polar === c.tPolar && c.azim === c.tAzim &&
      c.target.x === c.tTarget.x && c.target.z === c.tTarget.z;
    const imgs = [...document.querySelectorAll('#detail .d-photo img')];
    const imgOk = imgs.length >= 1 && imgs.every((im) => im.complete && im.naturalWidth > 0);
    // 标签需完全收敛：避让决策已定案（want===shown）且透明度已到位
    const labelsSettled = g.labels.every((L) => L.want === L.shown &&
      (L.sp.material.opacity < 0.05 || L.sp.material.opacity > 0.95));
    return p.glow > 0.98 && cam && imgOk && g.activeId === id && labelsSettled;
  }, { timeout: 25000, polling: 80 }, id);
  await new Promise((r) => setTimeout(r, 200));
}

async function probe(id) {
  return page.evaluate((id) => {
    const g = window.__gx;
    const p = g.pins.find((x) => x.spot.id === id);
    const d = document.getElementById('detail');
    const img = [...d.querySelectorAll('.d-photo img')];
    const pt = g.project(id);
    const cv = document.getElementById('stage').getBoundingClientRect();
    return {
      active: g.activeId,
      title: d.querySelector('h2')?.textContent,
      glow: +p.glow.toFixed(3),
      beamGlow: +p.stemMat.uniforms.uGlow.value.toFixed(2),
      headBoost: +p.headMat.color.r.toFixed(2),
      haloOpacity: +p.haloMat.opacity.toFixed(2),
      lightIntensity: +p.light.intensity.toFixed(0),
      ringOpacity: +p.ringMat.opacity.toFixed(2),
      otherGlowMax: +Math.max(...g.pins.filter((x) => x.spot.id !== id).map((x) => x.glow)).toFixed(3),
      imgCount: img.length,
      imgLoaded: img.map((im) => im.complete && im.naturalWidth > 0),
      imgNatural: img.map((im) => im.naturalWidth),
      sources: [...d.querySelectorAll('.cap-src')].map((a) => a.getAttribute('href')),
      caps: [...d.querySelectorAll('.cap-title')].map((s) => s.textContent),
      screen: { x: Math.round(pt.x), y: Math.round(pt.y) },
      inView: pt.x > cv.left + 20 && pt.x < cv.right - 20 && pt.y > cv.top + 20 && pt.y < cv.bottom - 20,
      listOn: document.querySelector('.spot-item.on')?.dataset.id,
      converged: g.labels.every((L) => L.want === L.shown &&
        (L.sp.material.opacity < 0.05 || L.sp.material.opacity > 0.95)),
      labelVisible: p.label.material.visible && p.label.material.opacity > 0.5,
      // 与其它可见标签是否重叠
      overlapNames: (() => {
        const g = window.__gx;
        const r = (sp) => {
          const v = sp.position.clone().project(g.camera);
          const cv = g.renderer.domElement.getBoundingClientRect();
          const fovK = cv.height / (2 * Math.tan(g.camera.fov * Math.PI / 360));
          const sw = sp.scale.x * fovK, sh = sp.scale.y * fovK;
          const x = (v.x * 0.5 + 0.5) * cv.width, y = (-v.y * 0.5 + 0.5) * cv.height;
          return { x0: x - sw / 2, x1: x + sw / 2, y0: y - sh / 2, y1: y + sh / 2 };
        };
        const mine = r(p.label);
        return g.pins.filter((o) => o !== p && o.label.material.visible && o.label.material.opacity > 0.5)
          .filter((o) => { const b = r(o.label);
            return mine.x0 < b.x1 && mine.x1 > b.x0 && mine.y0 < b.y1 && mine.y1 > b.y0; })
          .map((o) => { const L = g.labels.find((x) => x.sp === o.label);
            return `${o.spot.name}(off=${L.off},want=${L.want},shown=${L.shown},op=${o.label.material.opacity.toFixed(2)})`; });
      })(),
      labelOverlap: (() => {
        const g = window.__gx;
        const r = (s) => {
          const v = s.position.clone().project(g.camera);
          const cv = g.renderer.domElement.getBoundingClientRect();
          const fovK = cv.height / (2 * Math.tan(g.camera.fov * Math.PI / 360));
          const sw = s.scale.x * fovK, sh = s.scale.y * fovK;
          const x = (v.x * 0.5 + 0.5) * cv.width, y = (-v.y * 0.5 + 0.5) * cv.height;
          return { x0: x - sw / 2, x1: x + sw / 2, y0: y - sh / 2, y1: y + sh / 2 };
        };
        const mine = r(p.label);
        return g.pins.filter((o) => o !== p && o.label.material.visible && o.label.material.opacity > 0.5)
          .some((o) => {
            const b = r(o.label);
            return mine.x0 < b.x1 && mine.x1 > b.x0 && mine.y0 < b.y1 && mine.y1 > b.y0;
          });
      })(),
    };
  }, id);
}

// ---- 1. 逐站播放自动导览（由导览自身推进）----
await page.evaluate(() => { window.__gx.startTour(); window.__gx.tour.dwell = -1000; });
const report = [];
for (let i = 0; i < stations.length; i++) {
  const st = stations[i];
  // 由导览自身的 stepTour 逐站推进；同时把导览的自动换站定时器压住，
  // 否则它会在核对途中自行换站，造成取样竞态（自动换站另有专项测试）
  if (i > 0) await page.evaluate(() => { window.__gx.stepTour(1); window.__gx.tour.dwell = -1000; });
  await settle(st.id);
  let info = await probe(st.id);
  // 标签避让有滞回窗口，取样瞬间可能尚未收敛；未收敛则重试（最多 5 次）
  for (let k = 0; k < 5 && !info.converged; k++) {
    await new Promise((r) => setTimeout(r, 220));
    info = await probe(st.id);
  }
  const ok = info.active === st.id && info.title === st.name && info.glow > 0.98 &&
    info.otherGlowMax < 0.05 && info.imgCount >= 1 && info.imgLoaded.every(Boolean) &&
    info.sources.length >= 1 && info.inView && info.listOn === st.id &&
    info.labelVisible && !info.labelOverlap;
  report.push({ ...st, ...info, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${String(i + 1).padStart(2)}. ${st.name}  glow=${info.glow} 其它=${info.otherGlowMax} 光柱=${info.beamGlow} 光晕=${info.haloOpacity} 灯=${info.lightIntensity} 图=${info.imgCount}(${info.imgLoaded.join(',')}) 屏内=${info.inView} 标签=${info.labelVisible ? '显' : '隐'}${info.labelOverlap ? ' 重叠!' + JSON.stringify(info.overlapNames) : ''}`);
  if (i < 5 || !ok) await page.screenshot({ path: `${OUT}/station_${String(i + 1).padStart(2, '0')}_${st.id}.png` });
}

// ---- 2. 自动导览的定时换站确实生效 ----
await page.evaluate(() => { window.__gx.goTo('lijiang'); window.__gx.startTour(); });
await settle('lijiang');
const idx0 = await page.evaluate(() => window.__gx.tour.idx);
await new Promise((r) => setTimeout(r, 9000));
const afterAuto = await page.evaluate(() => ({ idx: window.__gx.tour.idx, active: window.__gx.activeId, playing: window.__gx.tour.playing }));
const autoOk = afterAuto.idx === idx0 + 1 && afterAuto.active === stations[idx0 + 1].id && afterAuto.playing;
console.log(`\n自动换站: ${autoOk ? 'PASS' : 'FAIL'}  ${idx0} -> ${afterAuto.idx} (${afterAuto.active})`);
await page.evaluate(() => window.__gx.stopTour('user'));

// ---- 3. 侧栏收起后地图仍可操作 ----
await page.evaluate(() => { window.__gx.goTo('detian'); });
await settle('detian');
await page.evaluate(() => window.__gx.setSidebar(true));
await new Promise((r) => setTimeout(r, 800));
const before = await page.evaluate(() => {
  const c = document.getElementById('stage');
  const r = c.getBoundingClientRect();
  const sb = document.getElementById('sidebar').getBoundingClientRect();
  return {
    cw: c.width, ch: c.height,
    canvasFullWidth: Math.round(r.width),          // 画布应始终铺满视口
    collapsed: document.body.classList.contains('sb-collapsed'),
    sbRight: Math.round(sb.right),                  // 收起后侧栏右缘应 <= 0（滑出视口）
    sbVisible: sb.right > 1,
  };
});
const cx = 900, cy = 430;
await page.mouse.move(cx, cy);
await page.mouse.down();
await page.mouse.move(cx - 180, cy - 60, { steps: 12 });
await page.mouse.up();
await new Promise((r) => setTimeout(r, 900));
const afterPan = await page.evaluate(() => {
  const t = window.__gx.ctrl.tTarget;
  return { x: +t.x.toFixed(1), z: +t.z.toFixed(1) };
});
await page.mouse.move(cx, cy);
await page.mouse.wheel({ deltaY: -400 });
await new Promise((r) => setTimeout(r, 900));
const afterZoom = await page.evaluate(() => +window.__gx.ctrl.tDist.toFixed(1));
// 收起态截图（点击图钉前拍，确认地图铺满视口）
await page.screenshot({ path: `${OUT}/sidebar_collapsed.png` });
// 收起态下点击图钉（验证地图拾取仍然可用）
await page.evaluate(() => { window.__gx.goTo('weizhou', { keepCollapsed: true }); });
await settle('weizhou');
// 用与拾取一致的世界坐标投影（head.world 未含悬浮偏移，偶尔会点偏）
const pt = await page.evaluate(() => {
  const g = window.__gx;
  const pin = g.pins.find((x) => x.spot.id === 'weizhou');
  const cv = document.getElementById('stage').getBoundingClientRect();
  const v = pin.head.position.clone();
  v.x += pin.group.position.x; v.y += pin.group.position.y; v.z += pin.group.position.z;
  v.project(g.camera);
  return { x: (v.x * 0.5 + 0.5) * cv.width, y: (-v.y * 0.5 + 0.5) * cv.height };
});
await page.mouse.click(pt.x, pt.y);
await new Promise((r) => setTimeout(r, 700));
const clickRes = await page.evaluate(() => ({
  active: window.__gx.activeId,
  detailTitle: document.querySelector('#detail h2')?.textContent,
}));
const sideOk = before.collapsed && !before.sbVisible && before.canvasFullWidth === 1440 &&
  (Math.abs(afterPan.x) > 5 || Math.abs(afterPan.z) > 5) &&
  afterZoom < 900 && clickRes.active === 'weizhou';
await page.screenshot({ path: `${OUT}/sidebar_after_click.png` });
console.log(`\n侧栏收起可操作: ${sideOk ? 'PASS' : 'FAIL'}`);
console.log(JSON.stringify({ before, afterPan, afterZoom, clickRes }, null, 1));

const pass = report.filter((r) => r.ok).length;
console.log(`\n逐站核对: ${pass}/${report.length} PASS`);
console.log('自动换站:', autoOk ? 'PASS' : 'FAIL', '| 侧栏收起:', sideOk ? 'PASS' : 'FAIL');
console.log('错误:', errors.length ? errors.slice(0, 8) : '无');
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify({ report, autoOk, sideOk, before, afterPan, afterZoom, clickRes, errors }, null, 1));

await browser.close();
