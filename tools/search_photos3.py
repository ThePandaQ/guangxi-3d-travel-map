import json, re, html, urllib.parse, urllib.request, os, sys, io, time
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0 Safari/537.36"
BAD = ("699pic.com","vcg.com","veer.com","nipic.com","58pic.com","huitu.com","tuchong.com",
       "shejidaren.com","moor","摄图","昵图","汇图","redocn","sucai")
QUERIES = {
 "beidishan": ["贵港北帝山旅游区 风光","北帝山 平南 丹霞 奇峰"],
 "tianshang": ["贵港天上草原 高山草甸","天上草原 平天山 贵港"],
 "bazaigou": ["钦州八寨沟 瀑布 溪流","八寨沟 钦北 峡谷"],
 "motusi": ["忻城莫土司衙署 建筑","莫土司衙署 来宾 古建筑"],
 "xielu": ["陆川谢鲁山庄 园林","谢鲁山庄 玉林 亭台"],
 "duqiao": ["容县都峤山 丹霞","都峤山 庆寿岩"],
 "dongxing": ["东兴口岸 中越友谊大桥","东兴国门 北仑河"],
 "guaishitan": ["防城港怪石滩 礁石 海浪","怪石滩 江山半岛 日出"],
 "shiwan": ["十万大山国家森林公园 上思 森林","十万大山 防城港 云海"],
 "jiuzhou": ["靖西旧州古镇 绣球 老街","旧州古镇 靖西 壮族"],
 "quyanghu": ["靖西渠洋湖 湖泊 峰林","渠洋湖 百色 风光"],
 "changshoucun": ["巴马长寿村 巴盘屯","巴马 长寿村 盘阳河"],
 "xiajianhe": ["宜州下枧河 刘三姐 风光","下枧河 河池 山水"],
 "danzhou": ["三江丹洲岛 古建筑","丹洲岛 融江 柳州"],
 "yuanbaoshan": ["融水元宝山 森林 云海","元宝山 柳州 风光"],
 "dalonghu": ["上林大龙湖 岛屿 峰林","大龙湖 南宁 风光"],
 "minzu": ["广西民族博物馆 建筑","广西民族博物馆 展厅 铜鼓"],
 "longzhou": ["龙州起义纪念馆 建筑","龙州起义 红八军 旧址"],
 "baliushan": ["梧州白云山 两江交汇","梧州白云山 观景亭"],
 "canghaihu": ["梧州苍海湖 湖景","苍海湖 梧州 公园"],
}
def bing(q, n=16):
    enc=urllib.parse.quote(q)
    url=f"https://cn.bing.com/images/async?q={enc}&first=0&count={n}&mmasync=1"
    r=urllib.request.Request(url,headers={"User-Agent":UA,"Referer":f"https://cn.bing.com/images/search?q={enc}","Accept-Language":"zh-CN,zh;q=0.9"})
    for a in range(3):
        try:
            with urllib.request.urlopen(r,timeout=30) as f: s=f.read().decode("utf-8","ignore")
            break
        except Exception:
            if a==2: return []
            time.sleep(2)
    out=[]
    for m in re.findall(r'm="(\{[^"]*\})"',s):
        try: d=json.loads(html.unescape(m))
        except Exception: continue
        u=d.get("murl")
        if not u or not u.lower().split("?")[0].endswith((".jpg",".jpeg",".png",".webp")): continue
        if any(b in u for b in BAD): continue
        out.append({"murl":u,"title":(d.get("t") or "").strip(),"page":d.get("purl") or ""})
    return out
os.makedirs("photos_raw",exist_ok=True)
meta=json.load(open("photo_meta.json",encoding="utf-8"))
for sid,qs in QUERIES.items():
    items=list(meta.get(sid,[])); seen={i["murl"] for i in items}; added=0
    for q in qs:
        for it in bing(q):
            if it["murl"] in seen: continue
            seen.add(it["murl"]); idx=len(items)+1
            ext=os.path.splitext(it["murl"].split("?")[0])[1].lower()
            if ext not in (".jpg",".jpeg",".png",".webp"): ext=".jpg"
            fn=f"photos_raw/{sid}_{idx:02d}{ext}"
            try:
                rq=urllib.request.Request(it["murl"],headers={"User-Agent":UA,"Referer":"https://cn.bing.com/"})
                with urllib.request.urlopen(rq,timeout=25) as f: data=f.read()
                if len(data)<8000: continue
                open(fn,"wb").write(data)
            except Exception: continue
            items.append({"file":fn,"title":it["title"],"page":it["page"],"murl":it["murl"],"query":q}); added+=1
        time.sleep(0.4)
    meta[sid]=items
    print(f"{sid}: +{added} 共{len(items)}")
json.dump(meta,open("photo_meta.json","w",encoding="utf-8"),ensure_ascii=False,indent=1)
print("saved")
