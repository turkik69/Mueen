#!/usr/bin/env python3
"""Generate Mueen PNG icons into icons/ (192, 512, maskable 512, apple-touch 180).

Requires Pillow:  pip install pillow
Run from repo root:  python3 scripts/generate-icons.py
Icons are binary, so they are generated locally rather than pushed via text tools.
"""
import os
from PIL import Image, ImageDraw, ImageFont

FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/noto/NotoKufiArabic-Black.ttf",
    "/usr/share/fonts/truetype/noto/NotoNaskhArabic-Bold.ttf",
]


def font(size):
    for p in FONT_CANDIDATES:
        try:
            return ImageFont.truetype(p, size)
        except Exception:
            continue
    return ImageFont.load_default()


def make(size, maskable=False, apple=False):
    S = 1024
    img = Image.new("RGB", (S, S), (247, 240, 234))
    d = ImageDraw.Draw(img)
    pad = 0 if (maskable or apple) else 40
    d.rounded_rectangle([pad, pad, S - pad, S - pad],
                        radius=0 if (maskable or apple) else 220,
                        fill=(255, 249, 243))
    cx, cy, r = S // 2, 430, 250
    cols = [(49, 93, 81), (216, 176, 143), (145, 168, 151), (22, 62, 52)]
    boxes = [(cx - r, cy - r, cx, cy), (cx, cy - r, cx + r, cy),
             (cx - r, cy, cx, cy + r), (cx, cy, cx + r, cy + r)]
    for (x0, y0, x1, y1), c in zip(boxes, cols):
        d.rounded_rectangle([x0 + 14, y0 + 14, x1 - 14, y1 - 14], radius=90, fill=c)
    d.text((cx, cy), "م", font=font(300), fill=(255, 249, 243), anchor="mm")
    d.text((cx, 830), "مُعين", font=font(110), fill=(91, 51, 40),
           anchor="mm", direction="rtl", language="ar")
    return img.resize((size, size), Image.LANCZOS)


def main():
    os.makedirs("icons", exist_ok=True)
    make(192).save("icons/icon-192.png")
    make(512).save("icons/icon-512.png")
    make(512, maskable=True).save("icons/icon-maskable-512.png")
    make(180, apple=True).save("icons/apple-touch-icon.png")
    print("icons written to icons/")


if __name__ == "__main__":
    main()
