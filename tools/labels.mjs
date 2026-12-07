import puppeteer from 'puppeteer-core';
import path from 'node:path';
const FILE='file:///'+path.resolve('广西3D旅行导览地图.html').replace(/\\/g,'/');
const b=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:'new',args:['--no-sandbox','--use-angle=d3d11','--enable-gpu','--hide-scrollbars']});
const p=await b.newPage();
await p.setViewport({width:1440,height:860});
await p.goto(FILE,{waitUntil:'load',timeout:120000});
await new Promise(r=>setTimeout(r,2500));

const res = await p.evaluate(async ()=>{
  const g=window.__gx;
  const snap=()=>g.labels.map(L=>L.shown);
  async function run(n, action){
    let flips=0, prev=snap();
    for(let i=0;i<n;i++){
      await new Promise(r=>requestAnimationFrame(r));
      if(action) action(i);
      const cur=snap();
      for(let j=0;j<cur.length;j++) if(cur[j]!==prev[j]) flips++;
      prev=cur;
    }
    return flips;
  }
  // 1) 静止 3 秒：应为 0
  g.goTo('lijiang');
  await new Promise(r=>setTimeout(r,3000));
  const still = await run(180);
  // 2) 一次飞行：镜头移动导致标签进出视口属正常
  const fly = await run(200, i=>{ if(i===5) g.goTo('weizhou'); });
  // 3) 飞行结束后静止：应为 0
  await new Promise(r=>setTimeout(r,2500));
  const after = await run(180);
  // 4) 同一站来回切换两次，统计每次飞行翻转
  const f2 = await run(200, i=>{ if(i===5) g.goTo('detian'); });
  return {stillFlips:still, flyFlips:fly, afterFlips:after, fly2Flips:f2};
});
console.log(JSON.stringify(res,null,1));
await b.close();
