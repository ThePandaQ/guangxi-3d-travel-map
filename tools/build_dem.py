"""抓取覆盖广西全域的高程（AWS Terrain Tiles / terrarium 编码），生成高程网格。
terrarium: h = R*256 + G + B/256 - 32768  (米)
输出: data/dem.json  {w,h,lng0,lng1,lat0,lat1,min,max,data(base64 uint16, 0..65535 归一化)}
"""
import base64, io, json, math, os, sys, urllib.request
import numpy as np
from PIL import Image

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0 Safari/537.36"

LNG0, LNG1 = 104.30, 112.20     # 省界实际 104.45~112.06，四周留余量
LAT0, LAT1 = 20.80, 26.50
Z = 8
N = 2 ** Z


def lng2x(lng):
    return (lng + 180.0) / 360.0 * N


def lat2y(lat):
    r = math.radians(lat)
    return (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * N


x0, x1 = int(math.floor(lng2x(LNG0))), int(math.floor(lng2x(LNG1)))
y0, y1 = int(math.floor(lat2y(LAT1))), int(math.floor(lat2y(LAT0)))
print(f"z={Z} 瓦片 x {x0}..{x1}  y {y0}..{y1}  共 {(x1-x0+1)*(y1-y0+1)} 张")

os.makedirs("dem", exist_ok=True)
tiles = {}
for ty in range(y0, y1 + 1):
    for tx in range(x0, x1 + 1):
        fn = f"dem/{Z}_{tx}_{ty}.png"
        if not (os.path.exists(fn) and os.path.getsize(fn) > 500):
            url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{tx}/{ty}.png"
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            for a in range(4):
                try:
                    with urllib.request.urlopen(req, timeout=40) as r:
                        open(fn, "wb").write(r.read())
                    break
                except Exception as e:
                    if a == 3:
                        raise
        a = np.asarray(Image.open(fn).convert("RGB")).astype(np.float64)
        tiles[(tx, ty)] = a[:, :, 0] * 256 + a[:, :, 1] + a[:, :, 2] / 256 - 32768

W = (x1 - x0 + 1) * 256
H = (y1 - y0 + 1) * 256
mosaic = np.zeros((H, W), dtype=np.float64)
for (tx, ty), arr in tiles.items():
    mosaic[(ty - y0) * 256:(ty - y0 + 1) * 256, (tx - x0) * 256:(tx - x0 + 1) * 256] = arr

print(f"拼接尺寸 {W}x{H}  高程 {mosaic.min():.1f} ~ {mosaic.max():.1f} m")

# 裁剪到广西范围（Web Mercator 像素坐标 → 经纬度）
def x2lng(x):
    return x / N * 360.0 - 180.0


def y2lat(y):
    n = math.pi - 2 * math.pi * y / N
    return math.degrees(math.atan(math.sinh(n)))


px0 = lng2x(LNG0) * 256 - x0 * 256
px1 = lng2x(LNG1) * 256 - x0 * 256
py0 = lat2y(LAT1) * 256 - y0 * 256
py1 = lat2y(LAT0) * 256 - y0 * 256
crop = mosaic[int(py0):int(py1), int(px0):int(px1)]
print(f"裁剪后 {crop.shape[1]}x{crop.shape[0]}")

# 重采样到目标网格（双线性）
TW, TH = 640, 460
img = Image.fromarray(crop.astype(np.float32), mode="F")
grid = np.asarray(img.resize((TW, TH), Image.BILINEAR), dtype=np.float64)

# 海面压到 0（负值/极小值视为海）
sea = grid <= 0.5
grid = np.where(sea, 0.0, grid)
hmin, hmax = float(grid.min()), float(grid.max())
print(f"重采样 {TW}x{TH}  高程 {hmin:.1f} ~ {hmax:.1f} m  海面占比 {sea.mean()*100:.1f}%")

# 归一化到 uint16
norm = np.clip((grid - hmin) / (hmax - hmin), 0, 1)
u16 = (norm * 65535).astype(np.uint16)

out = {
    "w": TW, "h": TH,
    "lng0": LNG0, "lng1": LNG1, "lat0": LAT0, "lat1": LAT1,
    "hmin": hmin, "hmax": hmax,
    "data": base64.b64encode(u16.tobytes()).decode(),
}
json.dump(out, open("data/dem.json", "w", encoding="utf-8"))
sz = os.path.getsize("data/dem.json")
print(f"已保存 data/dem.json  {sz/1024:.0f} KB")

# 预览图
pv = (norm * 255).astype(np.uint8)
Image.fromarray(pv).save("dem/preview.png")
print("预览 dem/preview.png")
