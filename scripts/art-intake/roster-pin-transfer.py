#!/usr/bin/env python3
"""Elite pin transferred to Mira and Leo (2026-12-04): Tariq's accepted pin
(the cleanest, 28 px) is cut out as its own transparent cosmetic, scaled to
the character's chest scale and placed on a flat part of the garment.
  python3 scripts/art-intake/roster-pin-transfer.py"""
import os
from PIL import Image
root = os.path.join(os.path.dirname(__file__), "../..")
src = Image.open(os.path.join(root, "art-intake/roster-171/overlays/tariq/neck-elitepin.png")).convert("RGBA")
pin = src.crop(src.getchannel("A").point(lambda v: 255 if v > 20 else 0).getbbox())
# centre (x, y), diameter, degrees
PLACE = {"mira": (286, 252, 24, -8), "leo": (292, 234, 22, 6)}
for key, (cx, cy, size, rot) in PLACE.items():
    p = pin.resize((size, size), Image.LANCZOS).rotate(rot, resample=Image.BICUBIC, expand=True)
    out = Image.new("RGBA", (418, 418), (0, 0, 0, 0))
    out.alpha_composite(p, (round(cx - p.width / 2), round(cy - p.height / 2)))
    out.save(os.path.join(root, "art-intake/roster-171/overlays", key, "neck-elitepin.png"))
    print(key, "ok")
