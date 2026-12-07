import json, os, re, sys, io, base64, hashlib
from PIL import Image
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

meta = json.load(open("photo_meta.json", encoding="utf-8"))
picks_src = open("src/picks.js", encoding="utf-8").read()
PICKS = {m[0]: [int(x) for x in m[1].split(",") if x.strip()]
         for m in re.findall(r'"?([a-z\-]+)"?:\s*\[([\d,\s]+)\]', picks_src)}

os.makedirs("photos_final", exist_ok=True)
out = {}
total = 0

for sid, nums in PICKS.items():
    items = meta[sid]
    arr = []
    for n in nums:
        it = items[n - 1]
        src = it["file"]
        im = Image.open(src).convert("RGB")
        # 统一裁成 16:10，宽度 720
        tw, th = 640, 400
        iw, ih = im.size
        sr = tw / th
        cr = iw / ih
        if cr > sr:  # 太宽 -> 裁两侧
            nw = int(ih * sr)
            x = (iw - nw) // 2
            im = im.crop((x, 0, x + nw, ih))
        else:        # 太高 -> 裁上下（偏上保留天空/主体）
            nh = int(iw / sr)
            y = int((ih - nh) * 0.35)
            im = im.crop((0, y, iw, y + nh))
        im = im.resize((tw, th), Image.LANCZOS)
        fn = f"photos_final/{sid}_{n}.jpg"
        im.save(fn, "JPEG", quality=68, optimize=True, progressive=True)
        sz = os.path.getsize(fn)
        total += sz
        b64 = base64.b64encode(open(fn, "rb").read()).decode()
        arr.append({
            "d": "data:image/jpeg;base64," + b64,
            "t": it["title"],
            "u": it["page"] or it["murl"],
        })
        print(f"{sid}_{n}: {sz//1024}KB  {it['title'][:38]}")
    out[sid] = arr

json.dump(out, open("photos_data.json", "w", encoding="utf-8"), ensure_ascii=False)
print(f"\n总大小: {total/1024/1024:.2f} MB, base64 约 {total*4/3/1024/1024:.2f} MB")
print("景点数:", len(out))
