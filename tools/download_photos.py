import json, os, sys, io, urllib.request, time, hashlib
from concurrent.futures import ThreadPoolExecutor
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"

# 已知低质/无关域名黑名单（股票图、Logo、示意图等）
BAD_HOST = ("699pic.com", "摄图", "vcg.com", "veer.com", "nipic.com",
            "58pic.com", "huitu.com", "tuchong.com", "shejidaren.com")

cands = json.load(open("photo_cands.json", encoding="utf-8"))
os.makedirs("photos_raw", exist_ok=True)

def ok_host(u):
    return not any(b in u for b in BAD_HOST)

jobs = []
for sid, items in cands.items():
    n = 0
    for it in items:
        if n >= 10:
            break
        if not ok_host(it["murl"]):
            continue
        n += 1
        jobs.append((sid, n, it))

print("下载任务:", len(jobs))

def dl(job):
    sid, n, it = job
    ext = os.path.splitext(it["murl"].split("?")[0])[1].lower()
    if ext not in (".jpg", ".jpeg", ".png", ".webp"):
        ext = ".jpg"
    fn = f"photos_raw/{sid}_{n:02d}{ext}"
    if os.path.exists(fn) and os.path.getsize(fn) > 8000:
        return (sid, n, fn, "cached", it)
    req = urllib.request.Request(it["murl"], headers={
        "User-Agent": UA, "Referer": "https://cn.bing.com/"})
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            data = r.read()
        if len(data) < 8000:
            return (sid, n, None, "too_small", it)
        open(fn, "wb").write(data)
        return (sid, n, fn, "ok", it)
    except Exception as e:
        return (sid, n, None, "err:" + str(e)[:40], it)

res = []
with ThreadPoolExecutor(max_workers=10) as ex:
    for r in ex.map(dl, jobs):
        res.append(r)

ok = [r for r in res if r[3] in ("ok", "cached")]
print(f"成功 {len(ok)} / {len(res)}")
fail = {}
for r in res:
    if r[3] not in ("ok", "cached"):
        fail[r[3]] = fail.get(r[3], 0) + 1
print("失败原因:", fail)

meta = {}
for sid, n, fn, st, it in ok:
    meta.setdefault(sid, []).append({"file": fn, "title": it["title"], "page": it["page"],
                                     "murl": it["murl"], "query": it["query"]})
json.dump(meta, open("photo_meta.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
for sid in sorted(meta):
    print(f"  {sid}: {len(meta[sid])}")
