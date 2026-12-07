import json, re, html, urllib.parse, urllib.request, os, sys, io, time
from PIL import Image, ImageDraw, ImageFont
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
BAD_HOST = ("699pic.com", "vcg.com", "veer.com", "nipic.com", "58pic.com", "huitu.com",
            "tuchong.com", "shejidaren.com", "moor", "摄图", "昵图", "汇图")

# 补搜：龙脊梯田/灵渠/七星岩 + 数量偏少的几个
QUERIES = {
    "longji": ["龙脊梯田 风光 摄影 实拍", "龙脊梯田 秋天 金黄 稻田", "龙脊梯田 灌水 梯田 晨雾"],
    "lingqu": ["兴安灵渠 景区 实景 照片", "灵渠 铧嘴 大小天平 实拍", "灵渠水街 兴安 古街"],
    "qixingyan": ["桂林七星岩 溶洞 钟乳石", "桂林七星公园 骆驼山 实景", "桂林七星景区 风光"],
    "lijiang": ["漓江 兴坪 山水 实拍 风光", "桂林漓江 竹筏 山水 摄影", "漓江 九马画山 风光"],
    "jintan": ["东兴万尾金滩 沙滩 实景", "京族三岛 金滩 海滩"],
    "bailangtan": ["防城港白浪滩 沙滩 实拍", "江山半岛 白浪滩 海景"],
    "bajiaozhai": ["资源八角寨 丹霞 实拍 风光", "桂林丹霞 八角寨 鲸鱼闹海"],
    "dashiwei": ["乐业大石围天坑 坑底 实景", "大石围天坑群 观景台 风光"],
}

def bing_search(q, count=16):
    enc = urllib.parse.quote(q)
    url = f"https://cn.bing.com/images/async?q={enc}&first=0&count={count}&mmasync=1"
    req = urllib.request.Request(url, headers={
        "User-Agent": UA, "Referer": f"https://cn.bing.com/images/search?q={enc}",
        "Accept-Language": "zh-CN,zh;q=0.9"})
    for a in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                s = r.read().decode("utf-8", "ignore")
            break
        except Exception:
            if a == 2:
                return []
            time.sleep(2)
    out = []
    for m in re.findall(r'm="(\{[^"]*\})"', s):
        try:
            d = json.loads(html.unescape(m))
        except Exception:
            continue
        murl = d.get("murl")
        if not murl:
            continue
        if not murl.lower().split("?")[0].endswith((".jpg", ".jpeg", ".png", ".webp")):
            continue
        if any(b in murl for b in BAD_HOST):
            continue
        out.append({"murl": murl, "title": (d.get("t") or "").strip(), "page": d.get("purl") or ""})
    return out

os.makedirs("photos_raw", exist_ok=True)
meta = json.load(open("photo_meta.json", encoding="utf-8"))

for sid, qs in QUERIES.items():
    seen = {it["murl"] for it in meta.get(sid, [])}
    items = list(meta.get(sid, []))
    added = 0
    for q in qs:
        for it in bing_search(q):
            if it["murl"] in seen:
                continue
            seen.add(it["murl"])
            idx = len(items) + 1
            ext = os.path.splitext(it["murl"].split("?")[0])[1].lower()
            if ext not in (".jpg", ".jpeg", ".png", ".webp"):
                ext = ".jpg"
            fn = f"photos_raw/{sid}_{idx:02d}{ext}"
            try:
                req = urllib.request.Request(it["murl"], headers={"User-Agent": UA, "Referer": "https://cn.bing.com/"})
                with urllib.request.urlopen(req, timeout=25) as r:
                    data = r.read()
                if len(data) < 8000:
                    continue
                open(fn, "wb").write(data)
            except Exception:
                continue
            items.append({"file": fn, "title": it["title"], "page": it["page"], "murl": it["murl"], "query": q})
            added += 1
        time.sleep(0.4)
    meta[sid] = items
    print(f"{sid}: 新增 {added}，共 {len(items)}")

json.dump(meta, open("photo_meta.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("saved")
