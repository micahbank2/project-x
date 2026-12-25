#!/usr/bin/env python3
"""Draws the plain Project X icon set into assets/project-x. Needs Pillow."""
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "assets" / "project-x"
TILE = (58, 64, 74, 255)
RING = (238, 240, 243, 255)
SCALE = 4


def tile(size: int, margin: float, radius: float) -> Image.Image:
    """A rounded slate tile with one light ring. Margin and radius are fractions of the size."""
    big = size * SCALE
    image = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    edge = margin * big
    side = big - 2 * edge
    draw.rounded_rectangle((edge, edge, big - edge - 1, big - edge - 1), radius * side, fill=TILE)
    center, outer, width = big / 2, 0.27 * side, 0.095 * side
    draw.ellipse(
        (center - outer, center - outer, center + outer, center + outer),
        outline=RING,
        width=round(width),
    )
    return image.resize((size, size), Image.LANCZOS)


OUT.mkdir(parents=True, exist_ok=True)
tile(1024, 0.098, 0.225).save(OUT / "project-x-macos-1024.png")
tile(1024, 0, 0.2).save(OUT / "project-x-universal-1024.png")
tile(180, 0, 0.2).save(OUT / "project-x-web-apple-touch-180.png")
for name, size in (("favicon-16x16", 16), ("favicon-32x32", 32), ("icon-192x192", 192), ("icon-512x512", 512)):
    tile(size, 0, 0.2).save(OUT / f"project-x-web-{name}.png")
tile(256, 0, 0.2).save(OUT / "project-x-web-favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
tile(256, 0, 0.2).save(OUT / "project-x-windows.ico", sizes=[(s, s) for s in (16, 32, 48, 64, 128, 256)])
