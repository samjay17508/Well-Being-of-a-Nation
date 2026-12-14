"""Draws the app icons into the folder given (used when the site is built)."""
import sys
from pathlib import Path
from PIL import Image, ImageDraw

out = Path(sys.argv[1] if len(sys.argv) > 1 else "icons")
out.mkdir(parents=True, exist_ok=True)


def icon(size, pad_frac, name):
    img = Image.new("RGB", (size, size), "#1B2430")
    d = ImageDraw.Draw(img)
    p = size * pad_frac
    w = size - 2 * p
    pts = [(0, 0.62), (0.18, 0.70), (0.36, 0.55), (0.54, 0.60), (0.72, 0.38), (1.0, 0.22)]
    xy = [(p + x * w, p + y * w) for x, y in pts]
    d.line(xy, fill="#F6F3EE", width=max(3, int(size * 0.055)), joint="curve")
    r = size * 0.055
    cx, cy = xy[-1]
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill="#E0786C")
    by = p + w * 0.86
    d.line([(p, by), (p + w, by)], fill="#5B6573", width=max(2, int(size * 0.02)))
    img.save(out / name)


icon(192, 0.18, "icon-192.png")
icon(512, 0.18, "icon-512.png")
icon(512, 0.28, "icon-maskable-512.png")
icon(180, 0.18, "apple-touch-icon.png")
