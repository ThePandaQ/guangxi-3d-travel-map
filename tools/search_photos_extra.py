"""抓取新增景点的候选照片（360 图搜），更新 photo_meta.json。"""
import json, os, re, sys, io, time, urllib.parse, urllib.request

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0 Safari/537.36"

BAD_SITE = ("nipic", "699pic", "vcg.com", "veer.com", "58pic", "huitu", "tuchong",
            "shejidaren", "redocn", "sucai", "moor", "全景", "摄图", "昵图", "汇图")
BAD_URL = ("bdstatic.com/a0b5", "qhimgs1.com", "itc.cn/images01")

QUERIES = {
    "museum-gx": ["广西壮族自治区博物馆 建筑", "广西博物馆 铜鼓 展厅"],
    "museum-gx-nature": ["广西自然博物馆", "广西自然博物馆 恐龙"],
    "museum-nanning": ["南宁博物馆 建筑", "南宁博物馆 展厅"],
    "museum-liuzhou-industry": ["柳州工业博物馆 蒸汽机车", "柳州工业博物馆 厂房"],
    "museum-bailiandong": ["柳州白莲洞洞穴科学博物馆", "白莲洞遗址"],
    "museum-guilin": ["桂林博物馆 建筑", "桂林博物馆 展厅"],
    "museum-guihai-beilin": ["桂海碑林博物馆", "桂林 龙隐岩 摩崖石刻"],
    "museum-zengpiyan": ["甑皮岩遗址博物馆", "甑皮岩 遗址"],
    "museum-hepu": ["合浦汉代文化博物馆", "合浦汉墓 文物"],
    "museum-wuzhou": ["梧州博物馆", "梧州 珠山 博物馆"],
    "museum-baise": ["右江民族博物馆", "百色 右江民族博物馆"],
    "museum-chongzuo": ["崇左市壮族博物馆", "崇左 壮族博物馆"],
    "food-guilin-mifen": ["桂林尚水美食街", "桂林 正阳步行街 小吃"],
    "food-nanning-zhongshan": ["南宁中山路美食街 夜市", "南宁 中山路 夜市"],
    "food-nanning-jianzheng": ["南宁建政路夜市", "建政路 小吃"],
    "food-liuzhou-luosifen": ["柳州螺蛳粉产业园", "螺蛳粉 生产线"],
    "food-liuzhou-qingyun": ["柳州青云夜市", "青云路 美食街"],
    "food-beihai-qiaogang": ["北海侨港风情街", "侨港 越南卷粉"],
    "food-wuzhou-bingquan": ["梧州冰泉豆浆馆", "冰泉豆浆 油条"],
    "food-yulin-cross": ["玉林十字街 夜市", "玉林 牛巴"],
    "food-guigang-dananmen": ["贵港大南门夜市", "贵港 大南门"],
    "food-baise-wenming": ["百色文明街 夜市", "百色 夜市 烧烤"],
    "food-hezhou-lingfeng": ["贺州灵峰广场", "贺州 牛肠酸"],
    "food-qinzhou-zhujiao": ["钦州二马路猪脚粉", "钦州 猪脚粉"],
    "food-fangchenggang-qisha": ["防城港企沙海鲜市场", "企沙 海鲜"],
    "food-hechi-yizhou": ["宜州龙仔夜市", "宜州 烤鱼"],
    "food-laibin-zhenghe": ["来宾政和步行街", "来宾 夜市"],
    "photo-guilin-riyue": ["桂林日月双塔 夜景", "杉湖 日月双塔"],
    "photo-yangshuo-west": ["阳朔西街 夜景", "阳朔西街"],
    "photo-shili-hualang": ["阳朔十里画廊 骑行", "十里画廊 月亮山"],
    "photo-nanning-baiyi": ["南宁百益上河城", "百益上河城 涂鸦"],
    "photo-nanning-tingzi": ["南宁亭子码头 日落", "亭子码头 邕江"],
    "photo-liuzhou-yaobu": ["柳州窑埠古镇 夜景", "窑埠古镇"],
    "photo-liuzhou-maanshan": ["柳州马鞍山 观景台", "柳州 马鞍山 夜景"],
    "photo-beihai-liuxia": ["北海流下村", "流下村 彩绘"],
    "photo-beihai-guantaoling": ["北海冠头岭 日落", "冠头岭 灯塔"],
    "photo-fangchenggang-tuhai": ["防城港涂海艺术村", "涂海艺术村 壁画"],
    "photo-qinzhou-xiliwan": ["钦州犀丽湾", "犀丽湾 海边秋千"],
    "photo-yulin-yuntian": ["玉林云天文化城", "云天文化城 建筑"],
    "photo-guigang-pingtian": ["贵港平天山 草甸", "平天山 风车"],
    "photo-hezhou-ailian": ["贺州爱莲湖公园 夜景", "爱莲湖 贺州"],
    "photo-baise-jiefang": ["百色解放街 骑楼", "百色粤东会馆"],
    "photo-chongzuo-taiping": ["崇左太平古城 夜景", "太平古城 崇左"],
    "photo-hechi-yuanbo": ["河池园博园", "宜州 金山湖 园博园"],
    "photo-laibin-jinhai": ["来宾金海公园", "金海公园 来宾"],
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
    items = []
    seen = set()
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
            if len(items) >= 10:
                break
        if len(items) >= 10:
            break
        time.sleep(0.5)
    meta[sid] = items
    print(f"{sid}: {len(items)} 张")
    for i, it in enumerate(items[:2], 1):
        print(f"    #{i} {it['title'][:50]}")

json.dump(meta, open("photo_meta.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("saved", len(meta))
