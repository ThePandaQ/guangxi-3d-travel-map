import json, re, html, urllib.parse, urllib.request, os, sys, io, time
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"

# 每个景点的检索词（尽量具体，避免歧义）
QUERIES = {
    "lijiang": ["桂林漓江 兴坪 山水风光", "漓江 黄布倒影 20元人民币背景"],
    "xiangbishan": ["桂林象鼻山 景区 实景", "象鼻山 水月洞 桂林"],
    "wangcheng": ["桂林独秀峰王城 景区", "靖江王城 桂林 城门"],
    "yulonghe": ["阳朔遇龙河 竹筏漂流", "遇龙河 阳朔 田园风光"],
    "longji": ["龙脊梯田 金坑大寨", "龙脊梯田 灌水 镜面"],
    "xingping": ["兴坪古镇 漓江 20元背景", "阳朔兴坪古镇 老街"],
    "ludiyan": ["桂林芦笛岩 溶洞 钟乳石"],
    "qixingyan": ["桂林七星岩 溶洞", "桂林七星公园 骆驼山"],
    "lingqu": ["兴安灵渠 铧嘴 分水", "灵渠 秦代运河 兴安"],
    "maorshan": ["桂林猫儿山 华南之巅", "猫儿山 云海 兴安"],
    "bajiaozhai": ["资源八角寨 丹霞地貌", "桂林丹霞八角寨 云海"],
    "yinzhiyan": ["荔浦银子岩 溶洞 钟乳石"],
    "qingxiushan": ["南宁青秀山 龙象塔", "青秀山 风景区 南宁"],
    "daming-shan": ["南宁大明山 云海 风光"],
    "yangmei": ["南宁扬美古镇 古建筑"],
    "detian": ["德天跨国瀑布 崇左", "德天瀑布 中越 瀑布群"],
    "huashan": ["宁明花山岩画 悬崖", "花山岩画 骆越 崇左"],
    "mingshi": ["大新明仕田园 风光", "明仕田园 竹筏 喀斯特"],
    "youyiguan": ["凭祥友谊关 关楼", "友谊关 镇南关 边境"],
    "weizhou": ["北海涠洲岛 鳄鱼山 火山", "涠洲岛 滴水丹屏 日落"],
    "yintan": ["北海银滩 沙滩 海景"],
    "laojie": ["北海老街 骑楼 夜景"],
    "baisecheng": ["百色起义纪念馆 纪念碑", "百色起义纪念园 景区"],
    "dashiwei": ["乐业大石围天坑 天坑群", "大石围天坑 坑底 观景台"],
    "tongling": ["靖西通灵大峡谷 通灵大瀑布"],
    "gulongshan": ["靖西古龙山大峡谷 漂流"],
    "equan": ["靖西鹅泉 泉水 风光"],
    "chengyang": ["三江程阳八寨 风雨桥", "程阳风雨桥 侗族 鼓楼"],
    "longtanhui": ["柳州龙潭公园 湖光"],
    "liuhou": ["柳州柳侯祠 柳宗元"],
    "huangyao": ["贺州黄姚古镇 带龙桥", "黄姚古镇 青石板街 夜景"],
    "guposhan": ["贺州姑婆山 瀑布 森林"],
    "yushilin": ["贺州玉石林 石林"],
    "baimodong": ["巴马百魔洞 溶洞 天坑"],
    "bainiaoyan": ["巴马百鸟岩 地下河 游船"],
    "sanmenhai": ["凤山三门海 天窗 游船", "三门海 地下河 碧水"],
    "sanniangwan": ["钦州三娘湾 中华白海豚", "三娘湾 海滩 钦州"],
    "bailangtan": ["防城港白浪滩 沙滩"],
    "jintan": ["东兴万尾金滩 京族 海滩"],
    "qilou": ["梧州骑楼城 骑楼建筑", "梧州骑楼城 夜景"],
    "longmu": ["梧州龙母庙 祖庙"],
    "zhenwuge": ["容县真武阁 悬空", "真武阁 容县 古建筑"],
    "darongshan": ["玉林大容山 草甸 天湖"],
    "xishan": ["桂平西山 风景名胜区", "桂平西山 龙华寺"],
    "yaoshan": ["金秀大瑶山 圣堂山 云海", "金秀瑶族自治县 瑶族"],
    "mulun": ["环江木论喀斯特 原始森林"],
    "sanjie": ["南宁三街两巷 骑楼 夜景"],
    "dongxixiang": ["桂林东西巷 历史文化街区"],
}

def bing_search(q, count=14):
    enc = urllib.parse.quote(q)
    url = f"https://cn.bing.com/images/async?q={enc}&first=0&count={count}&mmasync=1"
    req = urllib.request.Request(url, headers={
        "User-Agent": UA,
        "Referer": f"https://cn.bing.com/images/search?q={enc}",
        "Accept-Language": "zh-CN,zh;q=0.9",
    })
    for a in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                s = r.read().decode("utf-8", "ignore")
            break
        except Exception as e:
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
        if not murl or not murl.lower().split("?")[0].endswith((".jpg", ".jpeg", ".png", ".webp")):
            continue
        out.append({
            "murl": murl,
            "title": (d.get("t") or "").strip(),
            "page": d.get("purl") or "",
        })
    return out

os.makedirs("photos_raw", exist_ok=True)
result = {}
for sid, qs in QUERIES.items():
    seen = set()
    items = []
    for q in qs:
        for it in bing_search(q):
            if it["murl"] in seen:
                continue
            seen.add(it["murl"])
            items.append({**it, "query": q})
        time.sleep(0.4)
    result[sid] = items
    print(f"{sid}: {len(items)} 张候选")
    for it in items[:4]:
        print(f"    {it['title'][:42]}  <- {it['murl'][:80]}")

json.dump(result, open("photo_cands.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("\nsaved photo_cands.json")
