"""用 360 图搜（image.so.com/j）抓候选照片 —— Bing 异步接口被代理缓存污染已不可用。
输出更新 photo_meta.json
"""
import json, os, re, sys, io, time, urllib.parse, urllib.request

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0 Safari/537.36"

# 排除素材站/无版权图库
BAD_SITE = ("nipic", "699pic", "vcg.com", "veer.com", "58pic", "huitu", "tuchong",
            "shejidaren", "redocn", "sucai", "moor", "全景", "摄图", "昵图", "汇图")
BAD_URL = ("bdstatic.com/a0b5", "qhimgs1.com", "itc.cn/images01")   # 缩略图/聚合图，非原图

QUERIES = {
    "beidishan":   ["北帝山旅游区", "北帝山 平南 丹霞奇峰"],
    "tianshang":   ["贵港天上草原旅游景区", "天上草原 平天山 草甸"],
    "bazaigou":    ["钦州八寨沟", "八寨沟 瀑布 峡谷"],
    "motusi":      ["忻城莫土司衙署", "莫土司衙署 古建筑"],
    "xielu":       ["陆川谢鲁山庄", "谢鲁山庄 园林"],
    "duqiao":      ["容县都峤山", "都峤山 丹霞 庆寿岩"],
    "dongxing":    ["东兴口岸 中越友谊大桥", "东兴国门 北仑河"],
    "guaishitan":  ["防城港怪石滩", "怪石滩 礁石 海浪"],
    "shiwan":      ["十万大山国家森林公园", "十万大山 上思 森林"],
    "jiuzhou":     ["靖西旧州古镇", "旧州古镇 绣球"],
    "quyanghu":    ["靖西渠洋湖", "渠洋湖 湖泊 峰林"],
    "changshoucun": ["巴马长寿村 巴盘屯", "巴马 长寿村"],
    "xiajianhe":   ["宜州下枧河", "下枧河 刘三姐"],
    "danzhou":     ["三江丹洲岛", "丹洲岛 融江"],
    "yuanbaoshan": ["融水元宝山", "元宝山 森林"],
    "dalonghu":    ["上林大龙湖", "大龙湖 岛屿"],
    "minzu":       ["广西民族博物馆", "广西民族博物馆 建筑"],
    "longzhou":    ["龙州起义纪念馆", "龙州起义 红八军"],
    "baliushan":   ["梧州白云山", "梧州白云山 两江交汇"],
    "canghaihu":   ["梧州苍海湖", "苍海湖 公园"],
}


def so(q, pn=30):
    u = f"https://image.so.com/j?q={urllib.parse.quote(q)}&src=srp&pn={pn}"
    r = urllib.request.Request(u, headers={"User-Agent": UA, "Referer": "https://image.so.com/"})
    for a in range(3):
        try:
            with urllib.request.urlopen(r, timeout=30) as f:
                return json.loads(f.read().decode("utf-8", "ignore"))
        except Exception:
            if a == 2:
                return {}
            time.sleep(2)


os.makedirs("photos_raw", exist_ok=True)
meta = json.load(open("photo_meta.json", encoding="utf-8"))

for sid, qs in QUERIES.items():
    # 清掉之前 Bing 返回的垃圾候选
    items = []
    seen = set()
    added = 0
    for q in qs:
        d = so(q)
        for it in (d.get("list") or []):
            img = it.get("img") or ""
            title = (it.get("title") or "").strip()
            link = it.get("link") or ""
            site = (it.get("site") or "") + link
            if not img or not title:
                continue
            if any(b in site.lower() for b in BAD_SITE):
                continue
            if any(b in img for b in BAD_URL):
                continue
            if img in seen:
                continue
            seen.add(img)
            idx = len(items) + 1
            ext = os.path.splitext(img.split("?")[0])[1].lower()
            if ext not in (".jpg", ".jpeg", ".png", ".webp"):
                ext = ".jpg"
            fn = f"photos_raw/{sid}_{idx:02d}{ext}"
            try:
                rq = urllib.request.Request(img, headers={"User-Agent": UA, "Referer": "https://image.so.com/"})
                with urllib.request.urlopen(rq, timeout=25) as f:
                    data = f.read()
                if len(data) < 10000:
                    continue
                open(fn, "wb").write(data)
            except Exception:
                continue
            items.append({"file": fn, "title": title, "page": link, "murl": img, "query": q})
            added += 1
            if added >= 14:
                break
        if added >= 14:
            break
        time.sleep(0.5)
    meta[sid] = items
    print(f"{sid}: {len(items)} 张")
    for i, it in enumerate(items[:3], 1):
        print(f"    #{i} {it['title'][:40]}")

json.dump(meta, open("photo_meta.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("saved")
