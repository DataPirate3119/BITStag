#!/usr/bin/env python3
"""Draw BITStag's placeholder PWA icons (an original luggage-tag mark in the
Desert sand palette; no BITS or fest art). Writes public/icons/*.png."""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parents[2] / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)
TERRACOTTA = (184, 70, 31, 255)
SAND = (236, 211, 174, 255)
TEAL = (15, 103, 103, 255)


def draw(size: int, maskable: bool) -> Image.Image:
    scale = 4
    s = size * scale
    img = Image.new("RGBA", (s, s), TERRACOTTA if maskable else (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if not maskable:
        d.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.22), fill=TERRACOTTA)
    # Safe zone: maskable icons keep the mark inside the middle 60%.
    pad = s * (0.24 if maskable else 0.18)
    x0, y0, x1, y1 = pad, pad * 1.15, s - pad, s - pad * 1.15
    notch = (x1 - x0) * 0.28
    mid = (y0 + y1) / 2
    d.polygon([(x0 + notch, y0), (x1, y0), (x1, y1), (x0 + notch, y1), (x0, mid)], fill=SAND)
    r = (x1 - x0) * 0.07
    cx = x0 + notch * 0.95
    d.ellipse([cx - r, mid - r, cx + r, mid + r], fill=TERRACOTTA)
    # Three "linked" dots on the tag.
    dot = (x1 - x0) * 0.065
    for i, fx in enumerate((0.48, 0.66, 0.84)):
        px = x0 + (x1 - x0) * fx
        py = mid + (y1 - y0) * (0.18 if i % 2 == 0 else -0.18)
        d.ellipse([px - dot, py - dot, px + dot, py + dot], fill=TEAL)
    return img.resize((size, size), Image.LANCZOS)


for size in (192, 512):
    draw(size, False).save(OUT / f"icon-{size}.png")
    draw(size, True).save(OUT / f"maskable-{size}.png")
draw(180, True).convert("RGB").save(OUT / "apple-touch-icon.png")
print("wrote", sorted(p.name for p in OUT.iterdir()))
