import json, urllib.parse, urllib.request, time, sys, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"

QUERIES = [
    ("sanmenhai", "凤山三门海", "450000"),
    ("sanmenhai2", "三门海天窗群", "450000"),
    ("shengtangshan", "圣堂山", "450000"),
    ("bama-changshou", "巴马长寿村", "450000"),
    ("bainiaoyan", "百鸟岩", "450000"),
    ("jingxi-old", "靖西旧州古镇", "450000"),
    ("quyanghu", "渠洋湖", "450000"),
    ("gulongshan", "古龙山大峡谷", "450000"),
    ("beihai-weizhou-wharf", "北海国际客运港", "450000"),
    ("fangchenggang-isl", "江山半岛", "450000"),
    ("wanwei-jintan", "万尾金滩", "450000"),
    ("hechi-mulun", "木论喀斯特", "450000"),
    ("longzhou", "龙州起义纪念馆", "450000"),
    ("nanning-sanjie", "三街两巷", "450000"),
    ("liuzhou-liuhou", "柳侯祠", "450000"),
    ("guigang-jiulong", "九龙瀑布群", "450000"),
    ("yulin-darong", "玉林大容山", "450000"),
    ("hezhou-yurong", "贺州玉石林", "450000"),
    ("guilin-dongxi", "东西巷", "450000"),
    ("wuzhou-longmu", "龙母庙", "450000"),
]

def fetch(word, city):
    enc = urllib.parse.quote(word)
    url = f"https://www.amap.com/service/poiTips?words={enc}&city={city}"
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Referer": "https://ditu.amap.com/"})
    for a in range(3):
        try:
            with urllib.request.urlopen(req, timeout=25) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:
            if a == 2:
                return {"_err": str(e)}
            time.sleep(1.5)

out = {}
for sid, word, city in QUERIES:
    d = fetch(word, city)
    tips = (d.get("data") or {}).get("tip_list") or []
    cands = []
    for t in tips[:6]:
        tp = t.get("tip") or {}
        if tp.get("x") and tp.get("y"):
            cands.append({"name": tp.get("name"), "district": tp.get("district"),
                          "address": tp.get("address"), "x": tp.get("x"), "y": tp.get("y")})
    out[sid] = {"query": word, "cands": cands, "err": d.get("_err")}
    print(f"### {sid} ({word}) -> {len(cands)}" + (f" ERR" if d.get('_err') else ""))
    for c in cands[:5]:
        print(f"   - {c['name']} | {c['district']} | {c['address']} | {c['x']},{c['y']}")
    time.sleep(0.35)

json.dump(out, open("poi_raw2.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("\nsaved poi_raw2.json")
