#!/usr/bin/env python3
"""Pre-render base Theme Park launcher scenes into fast RLE files:
  build/PARKDAY.RLE  (512B VERA 12-bit palette + RLE 320x240 8bpp bitmap)
  build/PARKNGT.RLE  (512B VERA 12-bit palette + RLE 320x240 8bpp bitmap)

Dynamic elements drawn at runtime by BEVERAGE.SYSTEM:
  - FM:OK / PSG badge (x=204..254, y=29..41)
  - Selected card border + label color (draw_card_border)
  - Info plaque title / badges / description (draw_info_plaque_dyn)
    (The static plaque frame, divider line, and ARROWS...Q:QUIT bar are baked in!)
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "build"
ASSETS = (ROOT / "src" / "assets.h").read_text(encoding="utf-8")

def parse_array(name):
    m = re.search(rf"static const uint(?:8|16)_t {name}\[\d+\]\s*=\s*\{{([^}}]+)\}};", ASSETS)
    if not m:
        raise RuntimeError(f"Array not found: {name}")
    return [int(x, 0) for x in re.findall(r"0x[0-9A-Fa-f]+|\d+", m.group(1))]

PAL_DAY   = parse_array("pal_day")
PAL_NIGHT = parse_array("pal_night")
FONT_5X7  = parse_array("font_5x7")
ICON_DATA = parse_array("icon_data")

SIN32 = [
     0,  3,  6,  9, 11, 13, 15, 16,
    16, 16, 15, 13, 11,  9,  6,  3,
     0, -3, -6, -9,-11,-13,-15,-16,
   -16,-16,-15,-13,-11, -9, -6, -3
]

APPS = [
    ("Time",      "Pilot",   0),
    ("Mine",      "Rescue",  1),
    ("Alter Ego", None,      2),
    ("FreeGemas", None,      3),
    ("Othello",   None,      4),
    ("Melodius",  None,      5),
    ("Jukebox",   None,      6),
    ("VeraTest",  None,      7),
    ("A2DeskTop", None,      8),
    ("SD",        "Toolkit", 9),
]

CARD_W, CARD_H, GRID_X0, GRID_GAP, ROW0_Y, ROW1_Y = 58, 55, 7, 4, 64, 125
BANNER_X, BANNER_Y, BANNER_W, BANNER_H = 8, 10, 190, 24
THEME_X, THEME_Y, THEME_W, THEME_H = 204, 11, 50, 15
WHEEL_CX, WHEEL_CY, WHEEL_R = 290, 32, 18
HELP_X, HELP_Y, HELP_W, HELP_H = 304, 1, 14, 12

def rle_encode(data):
    out = bytearray()
    i = 0
    n = len(data)
    while i < n:
        val = data[i]
        run = 1
        while i + run < n and data[i + run] == val and run < 129:
            run += 1
        if run >= 3:
            out.append(0x80 | (run - 2))
            out.append(val)
            i += run
            continue
        lit_start = i
        i += 1
        while i < n and (i - lit_start) < 127:
            if i + 2 < n and data[i] == data[i + 1] == data[i + 2]:
                break
            i += 1
        out.append(i - lit_start)
        out.extend(data[lit_start:i])
    out.append(0x00)
    return bytes(out)

def render_park(night, out_path):
    W, H = 320, 240
    px = bytearray(W * H)
    pal = PAL_NIGHT if night else PAL_DAY

    def pset(x, y, c):
        if 0 <= x < W and 0 <= y < H:
            px[y * W + x] = c

    def rect(x, y, w, h, c):
        for yy in range(max(0, y), min(H, y + h)):
            row = yy * W
            for xx in range(max(0, x), min(W, x + w)):
                px[row + xx] = c

    def hline(x, y, w, c):
        rect(x, y, w, 1, c)

    def frame(x, y, w, h, c):
        hline(x, y, w, c)
        hline(x, y + h - 1, w, c)
        rect(x, y, 1, h, c)
        rect(x + w - 1, y, 1, h, c)

    def ch_draw(x, y, ch, fg, bg=0):
        code = ord(ch)
        if code < 32 or code > 122:
            code = 32
        g = FONT_5X7[(code - 32) * 8 : (code - 32) * 8 + 7]
        for r in range(7):
            bits = g[r]
            if bg:
                for c in range(6):
                    pset(x + c, y + r, fg if (bits & (0x80 >> c)) else bg)
            else:
                for c in range(5):
                    if bits & (0x80 >> c):
                        pset(x + c, y + r, fg)

    def text(x, y, s, fg, bg=0):
        for i, ch in enumerate(s):
            ch_draw(x + i * 6, y, ch, fg, bg)

    def text_shadow(x, y, s, fg, sh):
        text(x + 1, y + 1, s, sh, 0)
        text(x, y, s, fg, 0)

    def text_outline(x, y, s, fg, border):
        text(x - 1, y, s, border)
        text(x + 1, y, s, border)
        text(x, y - 1, s, border)
        text(x, y + 1, s, border)
        text(x, y, s, fg)

    # 1. Sky gradient
    for b in range(16):
        rect(0, b * 9, 320, 9, 16 + b)

    # 2. Clouds / Stars
    if not night:
        for cx, cy, cw in [(14, 48, 38), (120, 48, 46), (214, 46, 34)]:
            rect(cx + 4, cy, cw - 8, 4, 40)
            rect(cx, cy + 3, cw, 5, 40)
            rect(cx + 2, cy + 7, cw - 4, 2, 42)
    else:
        sx = [12,35,62,88,110,138,162,190,214,240,268,312,48,125,176,225,258,314]
        sy = [6,48,4,52,6,48,4,52,6,48,10,12,54,56,52,55,48,54]
        for i in range(18):
            pset(sx[i], sy[i], 40 + (i & 3))

    # 3. Hills & plaza
    rect(0, 136, 320, 24, 33)
    rect(0, 160, 320, 22, 32)
    rect(0, 182, 320, 58, 34)

    # Ferris wheel
    for i in range(32):
        wx = WHEEL_CX + (SIN32[(i + 8) & 31] * WHEEL_R) // 16
        wy = WHEEL_CY + (SIN32[i] * WHEEL_R) // 16
        pset(wx, wy, 80 if night else 5)
        if (i & 3) == 0:
            for s in range(1, 8):
                pset(WHEEL_CX + ((wx - WHEEL_CX) * s) // 8,
                     WHEEL_CY + ((wy - WHEEL_CY) * s) // 8, 14 if night else 1)
    rect(WHEEL_CX - 1, WHEEL_CY - 1, 3, 3, 80 if night else 5)
    for t in range(29):
        pset(WHEEL_CX - t // 3, WHEEL_CY + t, 15)
        pset(WHEEL_CX + t // 3, WHEEL_CY + t, 15)
        pset(WHEEL_CX - t // 3 - 1, WHEEL_CY + t, 1)
        pset(WHEEL_CX + t // 3 + 1, WHEEL_CY + t, 1)

    # Header & marquee banner
    text_outline(12, 1, "anomixer's Apple II VERA collection v1.0", 43 if night else 2, 1)
    rect(BANNER_X, BANNER_Y, BANNER_W, BANNER_H, 93)
    rect(BANNER_X + 2, BANNER_Y + 2, BANNER_W - 4, BANNER_H - 4, 92)
    for i in range(23):
        rect(BANNER_X + 4 + i * 8, BANNER_Y + 1, 3, 2, 56 + (i & 7))
        rect(BANNER_X + 4 + i * 8, BANNER_Y + BANNER_H - 3, 3, 2, 56 + ((i + 4) & 7))
    text_shadow(BANNER_X + 26, BANNER_Y + 8, "* BEVERAGE Theme Park *", 5, 1)

    sub = "BEyond VERA Gaming Experience"
    sx0 = BANNER_X + (BANNER_W - 174) // 2
    text_outline(sx0, 39, sub, 43 if night else 5, 1)
    acr_fg = 9 if night else 81
    for i, ch in enumerate(sub):
        if i in (0, 1, 7, 8, 9, 10, 12, 19):
            ch_draw(sx0 + i * 6, 39, ch, acr_fg, 0)

    # Theme pill + Help (?) button (FM badge is drawn dynamically at runtime)
    rect(THEME_X, THEME_Y, THEME_W, THEME_H, 1)
    rect(THEME_X + 1, THEME_Y + 1, THEME_W - 2, THEME_H - 2, 93 if night else 5)
    text(THEME_X + 7, THEME_Y + 5, "NIGHT" if night else " DAY ", 2 if night else 1, 0)

    rect(HELP_X, HELP_Y, HELP_W, HELP_H, 1)
    rect(HELP_X + 1, HELP_Y + 1, HELP_W - 2, HELP_H - 2, 93 if night else 7)
    ch_draw(HELP_X + 4, HELP_Y + 3, '?', 2, 0)

    # 10 Cards (unselected state; selected border/label redrawn dynamically)
    for idx, (l1, l2, icon_id) in enumerate(APPS):
        col = idx % 5
        row = idx // 5
        x = GRID_X0 + col * (CARD_W + GRID_GAP)
        y = ROW0_Y if row == 0 else ROW1_Y

        rect(x + 2, y + 2, CARD_W, CARD_H, 88)
        rect(x, y, CARD_W, CARD_H, 48)

        aw_a, aw_b = 93, 2
        if idx in (5, 6):
            aw_a, aw_b = 10, 71
        elif idx >= 7:
            aw_a, aw_b = 7, 11
        for i in range(7):
            rect(x + i * 8, y, 8, 7, aw_b if (i & 1) else aw_a)
        rect(x + 56, y, CARD_W - 56, 7, aw_b)
        hline(x, y + 7, CARD_W, 54)

        src = ICON_DATA[icon_id * 576 : (icon_id + 1) * 576]
        for r in range(24):
            for c in range(24):
                pset(x + 17 + c, y + 9 + r, src[r * 24 + c])

        frame(x, y, CARD_W, CARD_H, 50)
        frame(x - 1, y - 1, CARD_W + 2, CARD_H + 2, 32)
        tx = x + (CARD_W - len(l1) * 6) // 2
        if l2:
            text(tx, y + 36, l1, 52, 48)
            tx2 = x + (CARD_W - len(l2) * 6) // 2
            text(tx2, y + 45, l2, 52, 48)
        else:
            text(tx, y + 41, l1, 52, 48)

    # Static info plaque frame + divider + control hint bar
    px0, py0, pw0, ph0 = 8, 186, 304, 46
    rect(px0, py0, pw0, ph0, 94)
    frame(px0, py0, pw0, ph0, 95)
    hline(px0 + 4, py0 + 31, pw0 - 8, 50)
    text(px0 + 8, py0 + 35, "ARROWS/MOUSE  ENTER:PLAY  T:THEME  M:SFX  Q:QUIT", 14, 0)

    # Pack 512B palette + RLE bitmap
    pal_bytes = bytearray(512)
    for i in range(256):
        v = pal[i]
        pal_bytes[i * 2] = v & 0xFF
        pal_bytes[i * 2 + 1] = (v >> 8) & 0x0F
    rle = rle_encode(px)
    out_path.write_bytes(pal_bytes + rle)
    print(f"  {out_path.name}: {512 + len(rle)} bytes (raw 77312 B, {(512 + len(rle)) * 100 / 77312:.1f}%)")

if __name__ == "__main__":
    BUILD.mkdir(parents=True, exist_ok=True)
    render_park(False, BUILD / "PARKDAY.RLE")
    render_park(True,  BUILD / "PARKNGT.RLE")
