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
await page.setViewport({ width: 1440, height: 860, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
await page.goto(FILE, { waitUntil: 'load', timeout: 120000 });
await new Promise((r) => setTimeout(r, 2500));

const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' | ' + detail : ''}`);
}

// 1. 自定义路线：曲线、统计、光点
const custom = await page.evaluate(() => {
  const g = window.__gx;
  g.setRoute(['lijiang', 'yulonghe', 'photo-yangshuo-west', 'longji'], { fit: true });
  return {
    ids: g.routeState.ids.slice(),
    stats: g.routeStats(g.routeState.ids),
    curvePoints: g.routeState.curve?.points?.length || 0,
    pulse: !!g.routeState.pulse,
  };
});
check('自定义 4 站路线', custom.ids.length === 4 && custom.curvePoints > 2 && custom.pulse,
  JSON.stringify(custom.stats));
check('里程 / 天数统计', custom.stats.km > 0 && custom.stats.days >= 1,
  `${custom.stats.km} km / ${custom.stats.days} 天`);

// 2. 主题路线
await page.evaluate(() => document.getElementById('btnRoute').click());
await new Promise((r) => setTimeout(r, 300));
const panel = await page.evaluate(() => ({
  shown: document.getElementById('routePanel').classList.contains('show'),
  presets: document.querySelectorAll('.rp-preset').length,
}));
check('路线面板与主题卡片', panel.shown && panel.presets === 8, JSON.stringify(panel));

await page.evaluate(() => document.querySelector('.rp-preset[data-route="museum"]').click());
await new Promise((r) => setTimeout(r, 1200));
const preset = await page.evaluate(() => ({
  ids: window.__gx.routeState.ids.slice(),
  count: document.getElementById('rpCount').textContent,
  stat: document.getElementById('rpStat').textContent,
  list: document.querySelectorAll('.rp-item').length,
  curve: window.__gx.routeState.curve?.points?.length || 0,
}));
check('博物馆主题路线', preset.ids.length === 6 && preset.list === 6 && preset.curve > 2, preset.stat);
await page.screenshot({ path: `${OUT}/route_panel.png` });

// 3. 智能排序：顺序合法且总里程不增加
const before = await page.evaluate(() => ({
  ids: window.__gx.routeState.ids.slice(),
  km: window.__gx.routeStats(window.__gx.routeState.ids).km,
}));
await page.evaluate(() => document.getElementById('rpOptimize').click());
await new Promise((r) => setTimeout(r, 700));
const after = await page.evaluate(() => ({
  ids: window.__gx.routeState.ids.slice(),
  km: window.__gx.routeStats(window.__gx.routeState.ids).km,
}));
const sameSet = [...before.ids].sort().join(',') === [...after.ids].sort().join(',');
check('智能排序', sameSet && after.km <= before.km,
  `${before.km} km → ${after.km} km`);

// 4. 查看全程
await page.evaluate(() => { window.__gx.setRoute(window.__gx.routeState.ids); window.__gx.ctrl.tDist = 980; });
await new Promise((r) => setTimeout(r, 500));
const d0 = await page.evaluate(() => window.__gx.ctrl.tDist);
await page.evaluate(() => document.getElementById('rpFit').click());
await new Promise((r) => setTimeout(r, 1000));
const fitted = await page.evaluate(() => ({ d: window.__gx.ctrl.tDist, target: window.__gx.ctrl.tTarget.toArray() }));
check('查看全程镜头', fitted.d < d0 && fitted.d >= 360 && fitted.d <= 2200,
  `${Math.round(d0)} → ${Math.round(fitted.d)}`);

// 5. 清空
await page.evaluate(() => document.getElementById('rpClear').click());
await new Promise((r) => setTimeout(r, 300));
const cleared = await page.evaluate(() => ({ ids: window.__gx.routeState.ids.length, curve: !!window.__gx.routeState.curve }));
check('清空路线', cleared.ids === 0 && !cleared.curve, JSON.stringify(cleared));

// 6. 从景点弹窗加入路线
await page.evaluate(() => window.__gx.goTo('museum-gx'));
await page.waitForFunction(() => {
  const c = window.__gx.ctrl;
  return c.dist === c.tDist && c.target.distanceTo(c.tTarget) < 0.02;
}, { timeout: 15000, polling: 80 });
await new Promise((r) => setTimeout(r, 250));
const xy = await page.evaluate(() => {
  const g = window.__gx;
  const o = g.pins.find((x) => x.spot.id === 'museum-gx');
  const v = o.group.position.clone().add(o.head.position).project(g.camera);
  const r = document.getElementById('stage').getBoundingClientRect();
  return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
});
await page.mouse.click(xy.x, xy.y);
await new Promise((r) => setTimeout(r, 700));
await page.evaluate(() => document.querySelector('#spotPopup .sp-route').click());
await new Promise((r) => setTimeout(r, 500));
const added = await page.evaluate(() => ({
  ids: window.__gx.routeState.ids.slice(),
  btn: document.querySelector('#spotPopup .sp-route')?.textContent.trim(),
  panel: document.getElementById('routePanel').classList.contains('show'),
}));
check('弹窗加入路线', added.ids.includes('museum-gx') && added.btn.includes('已加入') && added.panel,
  JSON.stringify(added));

// 7. 手机宽度
await page.setViewport({ width: 390, height: 844 });
await new Promise((r) => setTimeout(r, 800));
await page.evaluate(() => { window.__gx.setSidebar(false); document.getElementById('routePanel').classList.add('show'); });
await new Promise((r) => setTimeout(r, 400));
const mobile = await page.evaluate(() => {
  const r = document.getElementById('routePanel').getBoundingClientRect();
  return {
    x: Math.round(r.x), right: Math.round(r.right), w: Math.round(r.width),
    vw: innerWidth, overflowX: document.documentElement.scrollWidth > innerWidth + 1,
  };
});
check('手机面板适配', mobile.x >= 0 && mobile.right <= mobile.vw && !mobile.overflowX, JSON.stringify(mobile));
await page.screenshot({ path: `${OUT}/route_mobile.png` });

const pass = checks.filter((c) => c.ok).length;
console.log(`\n路线规划: ${pass}/${checks.length} PASS`);
console.log('错误:', errors.length ? errors.slice(0, 5) : '无');
fs.writeFileSync(`${OUT}/route.json`, JSON.stringify({ checks, errors }, null, 1));
await browser.close();
