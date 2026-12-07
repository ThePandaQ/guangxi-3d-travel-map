import json, math, sys, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

# 广西范围（GCJ-02）
LNG0, LNG1 = 105.8, 112.1
LAT0, LAT1 = 20.85, 26.45

# 以南宁附近为投影中心做等距圆柱投影（局部区域误差可忽略）
LAT_C = 23.6
KX = math.cos(math.radians(LAT_C))

def proj(lng, lat):
    x = (lng - 108.8) * KX
    y = (lat - LAT_C)
    return x, y

def unproj(x, y):
    return x / KX + 108.8, y + LAT_C

# 世界单位缩放：1 度纬度 = 100 单位
S = 100.0
def to_world(lng, lat):
    # 世界坐标：x = 东，y = 上，z = 南（北 → -Z），保证右手系下不产生东西镜像
    x, y = proj(lng, lat)
    return x * S, -y * S

prov = json.load(open("data/gx_province.json", encoding="utf-8"))
cities = json.load(open("data/gx_cities.json", encoding="utf-8"))

def rings_of(geom):
    """返回 list of polygon，每个 polygon 是 list of ring（每个 ring 是点列）"""
    if geom["type"] == "Polygon":
        return [geom["coordinates"]]
    return geom["coordinates"]

def ring_area(ring):
    a = 0.0
    for i in range(len(ring) - 1):
        x1, y1 = ring[i][0], ring[i][1]
        x2, y2 = ring[i + 1][0], ring[i + 1][1]
        a += x1 * y2 - x2 * y1
    return abs(a) / 2

# 1) 省界：保留全部外环（主陆 + 涠洲岛等海岛），否则海岛景点会落在省域外
pgeom = prov["features"][0]["geometry"]
polys = rings_of(pgeom)
prov_rings = []
for poly in polys:
    outer = poly[0]
    if ring_area(outer) > 0.00004:      # 过滤极小碎岛
        prov_rings.append(outer)
prov_rings.sort(key=lambda r: -ring_area(r))
print(f"省界外环数: {len(prov_rings)}")
for r in prov_rings:
    xs = [p[0] for p in r]; ys = [p[1] for p in r]
    print(f"   面积={ring_area(r):.5f} 经度 {min(xs):.3f}~{max(xs):.3f} 纬度 {min(ys):.3f}~{max(ys):.3f}")
prov_ring = prov_rings[0]

# 简化
def simplify(ring, tol):
    out = [ring[0]]
    for p in ring[1:]:
        if abs(p[0] - out[-1][0]) + abs(p[1] - out[-1][1]) > tol:
            out.append(p)
    if out[-1] != ring[0]:
        out.append(ring[0])
    return out

prov_rings_s = [simplify(r, 0.006) for r in prov_rings]

# 2) 市界
city_data = []
for f in cities["features"]:
    p = f["properties"]
    g = f["geometry"]
    pl = rings_of(g)
    # 取面积最大的几个外环（去掉极小岛屿）
    outers = sorted(((ring_area(poly[0]), poly[0]) for poly in pl),
                    key=lambda t: -t[0])
    keep = [o for a, o in outers if a > 0.002][:6]
    rings = [simplify(r, 0.006) for r in keep]
    city_data.append({
        "name": p["name"],
        "center": p["center"],
        "rings": rings,
    })

# 3) 海岸线参考：把省界里所有点转世界坐标，供外轮廓使用
def wlist(ring):
    return [to_world(p[0], p[1]) for p in ring]

out = {
    "bounds": {"lng0": LNG0, "lng1": LNG1, "lat0": LAT0, "lat1": LAT1},
    "scale": S,
    "prov": wlist(prov_rings_s[0]),
    "provRings": [wlist(r) for r in prov_rings_s],
    "cities": [{"name": c["name"], "center": c["center"],
                "rings": [wlist(r) for r in c["rings"]]} for c in city_data],
}
json.dump(out, open("data/geo_world.json", "w", encoding="utf-8"), ensure_ascii=False)
print("省界点:", len(prov_rings_s[0]), "含海岛环", len(prov_rings_s))
print("市数:", len(city_data))
for c in city_data:
    print(f"  {c['name']}: {len(c['rings'])} 环, {[len(r) for r in c['rings']]}")
xs = [p[0] for p in out["prov"]]; ys = [p[1] for p in out["prov"]]
print(f"含海岛环数: {len(out['provRings'])}")
print(f"世界范围 X {min(xs):.1f}~{max(xs):.1f}  Y {min(ys):.1f}~{max(ys):.1f}")
