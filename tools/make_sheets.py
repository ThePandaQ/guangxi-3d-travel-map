import json, os, sys, io
from PIL import Image, ImageDraw, ImageFont
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

meta = json.load(open("photo_meta.json", encoding="utf-8"))
os.makedirs("sheets", exist_ok=True)

try:
    font = ImageFont.truetype("C:/Windows/Fonts/msyhbd.ttc", 22)
    small = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 16)
except Exception:
    font = small = ImageFont.load_default()

CELL_W, CELL_H = 300, 210
LABEL_H = 30
COLS = 5

for sid, items in meta.items():
    items = items[:10]
    rows = (len(items) + COLS - 1) // COLS
    W = COLS * CELL_W
    H = rows * (CELL_H + LABEL_H) + 44
    sheet = Image.new("RGB", (W, H), (18, 20, 26))
    d = ImageDraw.Draw(sheet)
    d.text((10, 8), f"{sid}  ({len(items)} 张)", font=font, fill=(255, 220, 120))
    for i, it in enumerate(items):
        r, c = divmod(i, COLS)
        x0 = c * CELL_W
        y0 = 44 + r * (CELL_H + LABEL_H)
        try:
            im = Image.open(it["file"]).convert("RGB")
            iw, ih = im.size
            s = min((CELL_W - 8) / iw, (CELL_H - 4) / ih)
            im = im.resize((max(1, int(iw * s)), max(1, int(ih * s))), Image.LANCZOS)
            sheet.paste(im, (x0 + (CELL_W - im.width) // 2, y0 + (CELL_H - im.height) // 2))
            d.text((x0 + 6, y0 + 2), f"#{i+1}  {iw}x{ih}", font=small, fill=(255, 255, 255),
                   stroke_width=2, stroke_fill=(0, 0, 0))
        except Exception as e:
            d.text((x0 + 6, y0 + 20), "ERR " + str(e)[:30], font=small, fill=(255, 90, 90))
        d.rectangle([x0 + 2, y0 + 2, x0 + CELL_W - 3, y0 + CELL_H - 1], outline=(70, 76, 92))
        d.text((x0 + 6, y0 + CELL_H + 2), it["title"][:26], font=small, fill=(190, 198, 215))
    sheet.save(f"sheets/{sid}.jpg", quality=82)
    print("sheet", sid, len(items))
print("done")
