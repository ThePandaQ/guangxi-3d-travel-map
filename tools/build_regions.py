"""生成：省域掩膜（含海岛）+ 市 ID 栅格 + 市界描边栅格。
全部与 DEM 同一地理范围，供着色器做"显眼的区域划分"。
输出 data/regions.json
"""
import base64, io, json, math, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

dem = json.load(open("data/dem.json", encoding="utf-8"))
geo = json.load(open("data/geo_world.json", encoding="utf-8"))

S = geo["scale"]
KX = math.cos(23.6 * math.pi / 180)
LNG_C, LAT_C = 108.8, 23.6


def to_world(lng, lat):
    # 必须与 build_geo.py / terrain.js 完全一致：z = 南（北 → -Z）
    return ((lng - LNG_C) * KX * S, -(lat - LAT_C) * S)


X0, Z0 = to_world(dem["lng0"], dem["lat0"])
X1, Z1 = to_world(dem["lng1"], dem["lat1"])

# ---- 1) 省域掩膜（DEM 分辨率，含海岛）----
W, H = dem["w"], dem["h"]


def w2px(x, z, w, h):
    return ((x - X0) / (X1 - X0) * w, (1 - (z - Z0) / (Z1 - Z0)) * h)


m = Image.new("L", (W, H), 0)
d = ImageDraw.Draw(m)
for ring in geo["provRings"]:
    d.polygon([w2px(p[0], p[1], W, H) for p in ring], fill=255)
# 膨胀 1 像素：边界上的景点（如德天瀑布紧贴中越边界）不至于落到掩膜外
m = m.filter(ImageFilter.MaxFilter(3))
prov = np.asarray(m)
print(f"省域掩膜 {W}x{H}  陆地占比 {prov.mean()/255*100:.1f}%")

# ---- 2) 市 ID 栅格（2 倍分辨率，供描边用）----
W2, H2 = W * 2, H * 2
idimg = Image.new("L", (W2, H2), 0)
d2 = ImageDraw.Draw(idimg)
names = []
for i, c in enumerate(geo["cities"], 1):
    names.append(c["name"])
    for ring in c["rings"]:
        d2.polygon([w2px(p[0], p[1], W2, H2) for p in ring], fill=i)
cid = np.asarray(idimg).astype(np.int32)
# 不再用省域掩膜清零：市多边形本身就是广西 14 市的范围，
# 用掩膜清零会让紧贴边界的点（德天瀑布）丢失所属市
print(f"市 ID 栅格 {W2}x{H2}  覆盖市数 {len(names)}")

# ---- 3) 市界描边：3x3 邻域内出现不同 ID 即为边界 ----
pad = np.pad(cid, 1, mode="edge")
mx = np.zeros_like(cid)
mn = np.full_like(cid, 999)
for dy in (-1, 0, 1):
    for dx in (-1, 0, 1):
        sl = pad[1 + dy:1 + dy + H2, 1 + dx:1 + dx + W2]
        mx = np.maximum(mx, sl)
        mn = np.minimum(mn, sl)
border = ((mx != mn) & (mx > 0)).astype(np.uint8) * 255
# 轻微模糊 → 着色器里线性采样得到柔和发光线
bimg = Image.fromarray(border).filter(ImageFilter.GaussianBlur(0.9))
border_s = np.asarray(bimg)
print(f"市界描边像素占比 {border_s.mean()/255*100:.2f}%")

# ---- 4) 省界描边 ----
pimg = Image.new("L", (W2, H2), 0)
d3 = ImageDraw.Draw(pimg)
for ring in geo["provRings"]:
    pts = [w2px(p[0], p[1], W2, H2) for p in ring]
    d3.line(pts + [pts[0]], fill=255, width=3)
pborder = np.asarray(pimg.filter(ImageFilter.GaussianBlur(1.1)))
print(f"省界描边像素占比 {pborder.mean()/255*100:.2f}%")

out = {
    "w": W, "h": H,
    "w2": W2, "h2": H2,
    "names": names,
    "mask": base64.b64encode(prov.tobytes()).decode(),
    "cityId": base64.b64encode(cid.astype(np.uint8).tobytes()).decode(),
    "cityBorder": base64.b64encode(border_s.tobytes()).decode(),
    "provBorder": base64.b64encode(pborder.tobytes()).decode(),
}
json.dump(out, open("data/regions.json", "w", encoding="utf-8"))
sz = len(json.dumps(out))
print(f"已保存 data/regions.json  {sz/1024/1024:.2f} MB")

Image.fromarray(cid.astype(np.uint8) * 17).save("dem/city_preview.png")
Image.fromarray(border_s).save("dem/border_preview.png")
