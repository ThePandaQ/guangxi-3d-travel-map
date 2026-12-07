import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const FILE='file:///'+path.resolve('广西3D旅行导览地图.html').replace(/\\/g,'/');
const OUT='test_out'; fs.mkdirSync(OUT,{recursive:true});
const b=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:'new',args:['--no-sandbox','--use-angle=d3d11','--enable-gpu','--hide-scrollbars']});
const p=await b.newPage();
const errs=[]; p.on('pageerror',e=>errs.push(String(e).slice(0,200)));
await p.setViewport({width:1440,height:860});
await p.goto(FILE,{waitUntil:'load',timeout:120000});
await new Promise(r=>setTimeout(r,2500));

// 1) 标签避让稳定性：镜头飞行途中统计每帧偏移/显隐翻转次数
const lab = await p.evaluate(async ()=>{
  const g=window.__gx;
  g.goTo('lijiang');
  await new Promise(r=>setTimeout(r,2500));
  const keys=()=>g.pins.map(x=>x.label.material.visible?String(x.label.position.y.toFixed(1)):'-');
  let flips=0, prev=null, frames=0;
  for(let i=0;i<200;i++){
    await new Promise(r=>requestAnimationFrame(r));
    if(i===5) g.goTo('weizhou');
    const cur=g.pins.map(x=>x.label.material.opacity>0.5?1:0);
    if(prev) for(let j=0;j<cur.length;j++) if(cur[j]!==prev[j]) flips++;
    prev=cur; frames++;
  }
  return {frames, visibilityFlips:flips, perFrame:+(flips/frames).toFixed(3)};
});
console.log('标签避让稳定性:',JSON.stringify(lab));

// 2) 窄屏适配
const resp={};
for(const [w,h,name] of [[1440,860,'desktop'],[1024,768,'laptop'],[768,1024,'tablet'],[390,844,'phone']]){
  await p.setViewport({width:w,height:h});
  await new Promise(r=>setTimeout(r,900));
  await p.evaluate(()=>{window.__gx.goTo('detian');});
  await new Promise(r=>setTimeout(r,1800));
  const r=await p.evaluate(()=>{
    const c=document.getElementById('stage');
    const sb=document.getElementById('sidebar').getBoundingClientRect();
    const pt=window.__gx.project('detian');
    const cv=c.getBoundingClientRect();
    return {canvas:c.width+'x'+c.height, sbW:Math.round(sb.width), sbRight:Math.round(sb.right),
      pinInView: pt.x>cv.left&&pt.x<cv.right&&pt.y>cv.top&&pt.y<cv.bottom,
      overflowX: document.documentElement.scrollWidth>window.innerWidth+1};
  });
  resp[name]=r;
  await p.screenshot({path:`${OUT}/resp_${name}.png`});
  console.log(name.padEnd(8),JSON.stringify(r));
}

// 3) 收起侧栏后窄屏也铺满
await p.setViewport({width:390,height:844});
await new Promise(r=>setTimeout(r,700));
await p.evaluate(()=>window.__gx.setSidebar(true));
await new Promise(r=>setTimeout(r,900));
const mob=await p.evaluate(()=>{const c=document.getElementById('stage');const sb=document.getElementById('sidebar').getBoundingClientRect();return {canvas:c.width+'x'+c.height, sbRight:Math.round(sb.right)};});
console.log('phone 收起:',JSON.stringify(mob));
await p.screenshot({path:`${OUT}/resp_phone_collapsed.png`});

console.log('errors:',errs.length?errs:'无');
fs.writeFileSync(`${OUT}/extra.json`,JSON.stringify({lab,resp,mob,errs},null,1));
await b.close();
