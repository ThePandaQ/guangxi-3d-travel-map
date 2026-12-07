import json,sys,io
from PIL import Image, ImageDraw, ImageFont
sys.stdout=io.TextIOWrapper(sys.stdout.buffer,encoding='utf-8')
meta=json.load(open("photo_meta.json",encoding="utf-8"))
try:
    font=ImageFont.truetype("C:/Windows/Fonts/msyhbd.ttc",22); small=ImageFont.truetype("C:/Windows/Fonts/msyh.ttc",15)
except Exception: font=small=ImageFont.load_default()
CW,CH,LH,COLS=300,200,28,5
def sheet(sid, idxs, out):
    rows=(len(idxs)+COLS-1)//COLS
    W=COLS*CW; H=rows*(CH+LH)+44
    im=Image.new("RGB",(W,H),(18,20,26)); d=ImageDraw.Draw(im)
    d.text((10,8),f"{sid} 候选 {idxs}",font=font,fill=(255,220,120))
    for k,n in enumerate(idxs):
        r,c=divmod(k,COLS); x0=c*CW; y0=44+r*(CH+LH)
        it=meta[sid][n-1]
        try:
            ph=Image.open(it["file"]).convert("RGB"); iw,ih=ph.size
            s=min((CW-8)/iw,(CH-4)/ih); ph=ph.resize((max(1,int(iw*s)),max(1,int(ih*s))),Image.LANCZOS)
            im.paste(ph,(x0+(CW-ph.width)//2,y0+(CH-ph.height)//2))
            d.text((x0+6,y0+2),f"#{n} {iw}x{ih}",font=small,fill=(255,255,255),stroke_width=2,stroke_fill=(0,0,0))
        except Exception as e:
            d.text((x0+6,y0+20),"ERR",font=small,fill=(255,90,90))
        d.rectangle([x0+2,y0+2,x0+CW-3,y0+CH-1],outline=(70,76,92))
        d.text((x0+6,y0+CH+2),it["title"][:26],font=small,fill=(190,198,215))
    im.save(out,quality=85); print("saved",out)
sheet("longji",[12,13,14,15,17,18,19,20,10,7],"sheets/pick_longji.jpg")
sheet("qixingyan",[12,13,14,15,16,17,18,19,20,4],"sheets/pick_qixingyan.jpg")
