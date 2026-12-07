import json, urllib.parse, urllib.request, time, sys, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"

# 候选景点：id, 查询词, 期望城市
QUERIES = [
    ("lijiang", "漓江景区", "桂林市"),
    ("xiangbishan", "象鼻山", "桂林市"),
    ("wangcheng", "独秀峰王城", "桂林市"),
    ("yulonghe", "遇龙河", "桂林市"),
    ("longji", "龙脊梯田", "桂林市"),
    ("xingping", "兴坪古镇", "桂林市"),
    ("ludiyan", "芦笛岩", "桂林市"),
    ("qixingyan", "七星岩", "桂林市"),
    ("lingqu", "灵渠", "桂林市"),
    ("maorshan", "猫儿山", "桂林市"),
    ("bajiaozhai", "八角寨", "桂林市"),
    ("yinzhiyan", "银子岩", "桂林市"),
    ("qingxiushan", "青秀山", "南宁市"),
    ("daming-shan", "大明山", "南宁市"),
    ("yangmei", "扬美古镇", "南宁市"),
    ("detian", "德天跨国瀑布", "崇左市"),
    ("huashan", "花山岩画", "崇左市"),
    ("mingshi", "明仕田园", "崇左市"),
    ("youyiguan", "友谊关", "崇左市"),
    ("weizhou", "涠洲岛", "北海市"),
    ("yintan", "北海银滩", "北海市"),
    ("laojie", "北海老街", "北海市"),
    ("baisecheng", "百色起义纪念园", "百色市"),
    ("dashiwei", "大石围天坑", "百色市"),
    ("tongling", "通灵大峡谷", "百色市"),
    ("jingxi-equan", "鹅泉", "百色市"),
    ("chengyang", "程阳八寨", "柳州市"),
    ("liuzhou-longtan", "龙潭公园", "柳州市"),
    ("sanjiang", "三江侗族自治县", "柳州市"),
    ("huangyao", "黄姚古镇", "贺州市"),
    ("guposhan", "姑婆山", "贺州市"),
    ("bama", "百魔洞", "河池市"),
    ("sanmenhai", "三门海", "河池市"),
    ("shuijinggong", "巴马水晶宫", "河池市"),
    ("sanniangwan", "三娘湾", "钦州市"),
    ("bailangtan", "白浪滩", "防城港市"),
    ("dongxing", "东兴口岸", "防城港市"),
    ("qilou", "梧州骑楼城", "梧州市"),
    ("zhenwuge", "真武阁", "玉林市"),
    ("darongshan", "大容山", "玉林市"),
    ("xishan", "桂平西山", "贵港市"),
    ("yaoshan", "金秀大瑶山", "来宾市"),
]

def fetch(word, city="450000"):
    enc = urllib.parse.quote(word)
    url = f"https://www.amap.com/service/poiTips?words={enc}&city={city}"
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Referer": "https://ditu.amap.com/"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=25) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:
            if attempt == 2:
                return {"_err": str(e)}
            time.sleep(1.5)

out = {}
for sid, word, city in QUERIES:
    d = fetch(word)
    tips = (d.get("data") or {}).get("tip_list") or []
    cands = []
    for t in tips[:6]:
        tp = t.get("tip") or {}
        cands.append({
            "name": tp.get("name"),
            "district": tp.get("district"),
            "address": tp.get("address"),
            "x": tp.get("x"), "y": tp.get("y"),
            "poiid": tp.get("poiid"),
        })
    out[sid] = {"query": word, "expect_city": city, "cands": cands, "err": d.get("_err")}
    print(f"### {sid} ({word}) -> {len(cands)} 条" + (f"  ERR {d.get('_err')}" if d.get('_err') else ""))
    for c in cands[:5]:
        print(f"   - {c['name']} | {c['district']} | {c['address']} | {c['x']},{c['y']}")
    time.sleep(0.35)

json.dump(out, open("poi_raw.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("\nsaved poi_raw.json")
