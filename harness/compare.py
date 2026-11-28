"""Side-by-side compare of WebKit layout snapshot vs PDF page 1 (top region).
usage: python3 harness/compare.py snap.png pdfpage1.png out.png [css_height] [margins_mm "top,left"]"""
import sys
from PIL import Image
import numpy as np
snap = Image.open(sys.argv[1]).convert('RGB'); pdf = Image.open(sys.argv[2]).convert('RGB')
H = int(float(sys.argv[4]) * 4) if len(sys.argv) > 4 else min(snap.height, 2400)
top, left = (18, 16)
if len(sys.argv) > 5: top, left = map(float, sys.argv[5].split(','))
s = 5.333333
mt, ml = top * 72 / 25.4 * s, left * 72 / 25.4 * s
W = snap.width
H = min(H, snap.height, int(pdf.height - mt))
crop = pdf.crop((int(round(ml)), int(round(mt)), int(round(ml)) + W, int(round(mt)) + H))
a = np.asarray(snap.crop((0, 0, W, H))).astype(int); b = np.asarray(crop).astype(int)
d = np.abs(a - b).sum(axis=2)
print('mean diff', round(d.mean(), 2), 'frac>60', round((d > 60).mean(), 4))
out = Image.new('RGB', (W * 2 + 10, H), 'red'); out.paste(snap.crop((0, 0, W, H)), (0, 0)); out.paste(crop, (W + 10, 0))
out = out.resize((out.width // 3, out.height // 3)); out.save(sys.argv[3])
