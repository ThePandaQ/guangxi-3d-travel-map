"""把广西省界栅格化成与 DEM 同分辨率的掩膜，用于裁剪全息地形。
输出: data/mask.json {w,h,data(base64, 每像素 1 字节 0/255)}
"""
import base64, io, json, math, sys
import numpy as np
from PIL import Image, ImageDraw

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

dem = json.load(open("data/dem.json", encoding="utf-8"))
geo = json.load(open("data/geo_world.json", encoding="utf-8"))
W, H = dem["w"], dem["h"]

S = geo["scale"]
KX = math.cos(23.6 * math.pi / 180)
LNG_C, LAT_C = 108.8, 23.6


def to_world(lng, lat):
    return ((lng - LNG_C) * KX * S, (lat - LAT_C) * S)


# DEM 网格四角对应的世界坐标
x_w0, z_w0 = to_world(dem["lng0"], dem["lat0"])   # 左下
x_w1, z_w1 = to_world(dem["lng1"], dem["lat1"])   # 右上
print(f"DEM 世界范围 X {x_w0:.1f}~{x_w1:.1f}  Z {z_w0:.1f}~{z_w1:.1f}")

# 世界坐标 → 掩膜像素（注意：纬度越高 z 越大，而图像 y 向下，所以 z 需翻转）
def w2px(x, z):
    u = (x - x_w0) / (x_w1 - x_w0)
    v = (z - z_w0) / (z_w1 - z_w0)
    return (u * W, (1 - v) * H)

img = Image.new("L", (W, H), 0)
d = ImageDraw.Draw(img)
ring = geo["prov"]
d.polygon([w2px(p[0], p[1]) for p in ring], fill=255)
mask = np.asarray(img)

print(f"掩膜 {W}x{H}  陆地区域占比 {mask.mean()/255*100:.1f}%")
out = {"w": W, "h": H, "data": base64.b64encode(mask.tobytes()).decode()}
json.dump(out, open("data/mask.json", "w", encoding="utf-8"))
print("已保存 data/mask.json", f"{len(out['data'])/1024:.0f} KB")

Image.fromarray(mask).save("dem/mask_preview.png")
