#!/usr/bin/env python3
"""
Generate Wiki-style 320x240 8bpp About pages for BEVERAGE:
  build/ABOUT1.RLE  (512B VERA 12-bit palette + RLE 320x240 bitmap) - What is A2VERA?
  build/ABOUT2.RLE  (512B VERA 12-bit palette + RLE 320x240 bitmap) - What is BEVERAGE?
Also writes build/about1_preview.png and build/about2_preview.png for visual inspection.
"""
import os
import re
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "build"
HW_PHOTO = ROOT / "assets" / "a2vera_hw.jpg"
ASSETS_H = ROOT / "src" / "assets.h"

W, H = 320, 240

# Fixed Wiki UI palette (indices 0..15)
UI_HEX = [
    "#000000",  # 0 transparent / black
    "#FFFFFF",  # 1 page white
    "#F6F8FA",  # 2 infobox light bg
    "#EAECF0",  # 3 header / rule bg
    "#A2A9B1",  # 4 border gray
    "#202122",  # 5 body charcoal ink
    "#54595D",  # 6 muted caption gray
    "#3366CC",  # 7 wiki link blue
    "#1A3A7A",  # 8 dark navy header
    "#D93838",  # 9 games red
    "#6A4C93",  # 10 music purple
    "#1982C4",  # 11 tools blue
    "#FFE066",  # 12 gold highlight
    "#2D8A4E",  # 13 park green
    "#E86800",  # 14 BEVERAGE orange
    "#FFFFFF",  # 15 white ink on dark/colored bars (stays white in dark mode!)
]

def hex_to_rgb(h):
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))

def rgb_to_vera12(r, g, b):
    # Snap to 4-bit per channel (0x0RGB)
    return ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)

def load_font_5x7():
    txt = ASSETS_H.read_text(encoding="utf-8")
    m = re.search(r"static const uint8_t font_5x7\[\d+\]\s*=\s*\{([^}]+)\};", txt)
    if not m:
        raise RuntimeError("font_5x7 not found in src/assets.h")
    vals = [int(x, 0) for x in re.findall(r"0x[0-9A-Fa-f]+|\d+", m.group(1))]
    return vals

FONT_5X7 = load_font_5x7()

# Compact 3x5 mini font for dense infobox rows (uppercase + digits + punctuation)
MINI_FONT = {
    ' ': ['   ','   ','   ','   ','   '],
    '!': [' # ',' # ',' # ','   ',' # '],
    '/': ['  #','  #',' # ','#  ','#  '],
    ':': ['   ',' # ','   ',' # ','   '],
    '.': ['   ','   ','   ','   ',' # '],
    ',': ['   ','   ','   ',' # ','#  '],
    '-': ['   ','   ','###','   ','   '],
    '+': ['   ',' # ','###',' # ','   '],
    '(': ['  #',' # ',' # ',' # ','  #'],
    ')': ['#  ',' # ',' # ',' # ','#  '],
    '"': ['# #','# #','   ','   ','   '],
    '\'':[' # ',' # ','   ','   ','   '],
    '$': [' ##','## ',' # ',' ##','## '],
    '?': ['## ','  #',' # ','   ',' # '],
    '~': ['   ',' # ','# #','   ','   '],
    '0': ['###','# #','# #','# #','###'],
    '1': [' # ','## ',' # ',' # ','###'],
    '2': ['###','  #','###','#  ','###'],
    '3': ['###','  #','###','  #','###'],
    '4': ['# #','# #','###','  #','  #'],
    '5': ['###','#  ','###','  #','###'],
    '6': ['###','#  ','###','# #','###'],
    '7': ['###','  #','  #',' # ',' # '],
    '8': ['###','# #','###','# #','###'],
    '9': ['###','# #','###','  #','###'],
    'A': [' # ','# #','###','# #','# #'],
    'B': ['## ','# #','## ','# #','## '],
    'C': [' ##','#  ','#  ','#  ',' ##'],
    'D': ['## ','# #','# #','# #','## '],
    'E': ['###','#  ','## ','#  ','###'],
    'F': ['###','#  ','## ','#  ','#  '],
    'G': [' ##','#  ','# #','# #',' ##'],
    'H': ['# #','# #','###','# #','# #'],
    'I': ['###',' # ',' # ',' # ','###'],
    'J': ['  #','  #','  #','# #',' # '],
    'K': ['# #','# #','## ','# #','# #'],
    'L': ['#  ','#  ','#  ','#  ','###'],
    'M': ['# #','###','###','# #','# #'],
    'N': ['# #','###','###','# #','# #'],
    'O': [' # ','# #','# #','# #',' # '],
    'P': ['## ','# #','## ','#  ','#  '],
    'Q': [' # ','# #','# #',' ##','  #'],
    'R': ['## ','# #','## ','# #','# #'],
    'S': [' ##','#  ',' # ','  #','## '],
    'T': ['###',' # ',' # ',' # ',' # '],
    'U': ['# #','# #','# #','# #','###'],
    'V': ['# #','# #','# #','# #',' # '],
    'W': ['# #','# #','###','###','# #'],
    'X': ['# #','# #',' # ','# #','# #'],
    'Y': ['# #','# #',' # ',' # ',' # '],
    'Z': ['###','  #',' # ','#  ','###'],
}

class Canvas8:
    def __init__(self, palette_rgb):
        self.pal = list(palette_rgb)
        self.px = bytearray([1] * (W * H)) # default white

    def pset(self, x, y, c):
        if 0 <= x < W and 0 <= y < H:
            self.px[y * W + x] = c

    def rect(self, x, y, w, h, c):
        for yy in range(max(0, y), min(H, y + h)):
            row = yy * W
            for xx in range(max(0, x), min(W, x + w)):
                self.px[row + xx] = c

    def hline(self, x, y, w, c):
        self.rect(x, y, w, 1, c)

    def frame(self, x, y, w, h, c):
        self.rect(x, y, w, 1, c)
        self.rect(x, y + h - 1, w, 1, c)
        self.rect(x, y, 1, h, c)
        self.rect(x + w - 1, y, 1, h, c)

    def text5x7(self, x, y, s, c, bold=False):
        cx = x
        for ch in s:
            code = ord(ch)
            if 32 <= code <= 122:
                g = FONT_5X7[(code - 32) * 8 : (code - 32) * 8 + 7]
                for r in range(7):
                    bits = g[r]
                    for col in range(5):
                        if bits & (0x80 >> col):
                            self.pset(cx + col, y + r, c)
                            if bold:
                                self.pset(cx + col + 1, y + r, c)
            cx += 6

    def text_mini(self, x, y, s, c, spacing=4):
        cx = x
        for ch in s.upper():
            g = MINI_FONT.get(ch, MINI_FONT[' '])
            for r in range(5):
                row = g[r]
                for col in range(3):
                    if row[col] == '#':
                        self.pset(cx + col, y + r, c)
            cx += spacing

    def save_vera_and_preview(self, dat_path, png_path):
        # Pack 512-byte VERA 12-bit palette (little endian 0x0RGB)
        pal_bytes = bytearray(512)
        for i in range(256):
            r, g, b = self.pal[i]
            v = rgb_to_vera12(r, g, b)
            pal_bytes[i * 2] = v & 0xFF
            pal_bytes[i * 2 + 1] = (v >> 8) & 0x0F

        rle = rle_encode(self.px)
        dat_path.write_bytes(pal_bytes + rle)
        print(f"  {dat_path.name}: {512 + len(rle)} bytes (raw 77312 B, {(512 + len(rle)) * 100 / 77312:.1f}%)")

        # Save true-to-VERA-12bit preview PNG
        img = Image.new("RGB", (W, H))
        out_px = img.load()
        for y in range(H):
            row = y * W
            for x in range(W):
                r, g, b = self.pal[self.px[row + x]]
                # Quantize preview to 4-bit per channel so it matches real VERA output!
                out_px[x, y] = ((r >> 4) * 17, (g >> 4) * 17, (b >> 4) * 17)
        img.save(png_path)


def prepare_hw_photo(tw, th):
    """Crop the A2VERA hardware photo tightly around the boards & ribbon cable,
    resize to (tw, th), and quantize to 240 colors (indices 16..255)."""
    im = Image.open(HW_PHOTO).convert("RGB")
    iw, ih = im.size
    # Tight crop around the green card, red VERA X6.1 module, and rainbow ribbon
    crop_box = (int(iw * 0.01), int(ih * 0.25), int(iw * 0.99), int(ih * 0.98))
    im = im.crop(crop_box)
    im = im.resize((tw, th), Image.Resampling.LANCZOS)
    q = im.quantize(colors=240, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG)
    raw_pal = q.getpalette()[:240 * 3]
    pal_240 = [(raw_pal[i * 3], raw_pal[i * 3 + 1], raw_pal[i * 3 + 2]) for i in range(240)]
    q_px = list(q.get_flattened_data())
    return pal_240, q_px


def draw_wiki_chrome(cv, title, page_label):
    # Clean Wiki top bar
    cv.rect(0, 0, W, 18, 8)
    cv.hline(0, 18, W, 12)
    cv.text5x7(8, 5, title, 15, bold=True)

    # Page indicator pill [1/2]
    cv.rect(252, 3, 38, 12, 2)
    cv.frame(252, 3, 38, 12, 4)
    cv.text5x7(262, 6, page_label, 5)

    # Close button [X]
    cv.rect(294, 3, 20, 12, 9)
    cv.frame(294, 3, 20, 12, 15)
    cv.text5x7(301, 6, "X", 15)

    # Footer bar
    cv.rect(0, 224, W, 16, 3)
    cv.hline(0, 223, W, 4)
    cv.text_mini(8, 229, "SPACE/ENTER/CLICK: NEXT PAGE", 5)
    cv.text_mini(206, 229, "ESC/Q/?/X: BACK", 7)


def rle_encode(data):
    """Simple fast byte-stream RLE:
       0x00       : end of stream
       0x01..0x7F : literal run of n raw bytes
       0x80..0xFF : repeat next 1 byte ((n & 0x7F) + 2) times (2..129)
    """
    out = bytearray()
    i = 0
    n = len(data)
    while i < n:
        # Count repeat run
        val = data[i]
        run = 1
        while i + run < n and data[i + run] == val and run < 129:
            run += 1
        if run >= 3:
            out.append(0x80 | (run - 2))
            out.append(val)
            i += run
            continue
        # Literal run (up to 127 bytes, stop before a run of 3+)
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


def build_page1():
    ui_rgb = [hex_to_rgb(c) for c in UI_HEX]
    pw, ph = 120, 88
    photo_pal, photo_px = prepare_hw_photo(pw, ph)
    full_pal = ui_rgb + photo_pal

    cv = Canvas8(full_pal)
    draw_wiki_chrome(cv, "A2VERA - Encyclopedia", "1/2")

    # Left article column (x=6..182)
    cv.text5x7(8, 25, "What is A2VERA?", 7, bold=True)
    cv.hline(8, 34, 172, 4)

    cv.text_mini(8, 40, "A2VERA BRINGS THE COMMANDER X16", 5)
    cv.text_mini(8, 48, "VERA FPGA VIDEO AND SOUND CARD", 5)
    cv.text_mini(8, 56, "TO APPLE II, II+, //E AND IIGS.", 5)

    cv.text_mini(8, 67, "IT PAIRS THE VERA MODULE WITH AN", 5)
    cv.text_mini(8, 75, "ON-BOARD YM2151 / OPM2151 FM CHIP", 5)
    cv.text_mini(8, 83, "FOR ARCADE-GRADE GRAPHICS+AUDIO.", 5)

    cv.text5x7(8, 97, "Key Features", 7, bold=True)
    cv.hline(8, 106, 172, 4)

    feats = [
        ("640X480 VGA / 240P RGB, NTSC", 9),
        ("320X240 256-COLOR BITMAP+TILE", 9),
        ("128 HARDWARE SPRITES + VERA FX", 14),
        ("16-CH PSG + 8-BIT STEREO PCM", 10),
        ("YM2151 / OPM2151 8-OP FM CHIP", 10),
        ("MICROSD CARD SPI (FAT32) PORT", 11),
        ("128 KB INTERNAL VIDEO RAM", 11),
        ("SLOT 2 ($C200) OR 4 ($C400)", 13),
    ]
    fy = 112
    for text, dot_c in feats:
        cv.rect(9, fy + 1, 3, 3, dot_c)
        cv.text_mini(15, fy, text, 5)
        fy += 9

    cv.text5x7(8, 189, "Emulators", 7, bold=True)
    cv.hline(8, 198, 172, 4)
    cv.text_mini(8, 203, "APPLEWIN (VERA FORK), APPLE2TS,", 7)
    cv.text_mini(8, 211, "A2EMU-VERA, AND MICROM8.", 7)

    # Right Wiki Infobox (x=186..314, y=22..219)
    ix, iy, iw, ih = 186, 22, 128, 197
    cv.rect(ix, iy, iw, ih, 2)
    cv.frame(ix, iy, iw, ih, 4)

    # Infobox title
    cv.rect(ix + 1, iy + 1, iw - 2, 13, 8)
    cv.text_mini(ix + 22, iy + 5, "A2VERA HARDWARE", 15)

    # Real hardware photo (offset indices +16)
    px0, py0 = ix + 4, iy + 17
    cv.frame(px0 - 1, py0 - 1, pw + 2, ph + 2, 4)
    for y in range(ph):
        dst_row = (py0 + y) * W + px0
        src_row = y * pw
        for x in range(pw):
            cv.px[dst_row + x] = 16 + photo_px[src_row + x]

    # Photo caption
    cv.text_mini(ix + 10, py0 + ph + 4, "A2VERA EV1 + VERA X6.1", 6)
    cv.hline(ix + 4, py0 + ph + 11, iw - 8, 4)

    # Infobox specs table
    rows = [
        ("TYPE",   "FPGA VIDEO/AUDIO"),
        ("HOST",   "APPLE II FAMILY"),
        ("AUDIO",  "PSG+PCM+OPM2151"),
        ("VIDEO",  "VGA/NTSC/RGB"),
        ("VERA",   "F. VAN DEN HOEF"),
        ("A2VERA", "JOE WAVICLE BURKS"),
        ("EMU",    "MICHAEL MORRISON"),
    ]
    ry = py0 + ph + 15
    for k, v in rows:
        cv.text_mini(ix + 5, ry, k, 7)
        cv.text_mini(ix + 38, ry, v, 5)
        ry += 10
        if ry < iy + ih - 8:
            cv.hline(ix + 4, ry - 3, iw - 8, 3)

    cv.save_vera_and_preview(BUILD / "ABOUT1.RLE", BUILD / "about1_preview.png")


def build_page2():
    ui_rgb = [hex_to_rgb(c) for c in UI_HEX] + [(0, 0, 0)] * 240
    cv = Canvas8(ui_rgb)
    draw_wiki_chrome(cv, "anomixer's BEVERAGE", "2/2")

    # Lead banner
    cv.rect(6, 23, 308, 28, 2)
    cv.frame(6, 23, 308, 28, 4)
    cv.text5x7(12, 27, "BE", 14, bold=True)
    cv.text5x7(24, 27, "yond ", 5)
    cv.text5x7(54, 27, "VERA", 14, bold=True)
    cv.text5x7(78, 27, " ", 5)
    cv.text5x7(84, 27, "G", 14, bold=True)
    cv.text5x7(90, 27, "aming ", 5)
    cv.text5x7(126, 27, "E", 14, bold=True)
    cv.text5x7(132, 27, "xperience  (v1.0)", 5)
    cv.text_mini(12, 39, "ALL-IN-ONE 32MB BOOTABLE PRODOS HDV COLLECTION FOR A2VERA.", 6)

    # Left column: 11 bundled apps
    cv.text5x7(8, 58, "Bundled Software (11)", 7, bold=True)
    cv.hline(8, 67, 154, 4)

    items = [
        ("GAMES", 9, [
            "TIME PILOT (1982 ARCADE)",
            "MINE RESCUE (H.E.R.O.)",
            "ALTER EGO (26 LEVELS)",
            "FREEGEMAS (MATCH-3)",
            "CX16-OTHELLO (AI+MOUSE)",
        ]),
        ("MUSIC", 10, [
            "MELODIUS (94 ZSM TRACKS)",
            "JUKEBOX (PSG + 8KHZ PCM)",
        ]),
        ("DEMO / DESKTOP / SD", 11, [
            "VERATEST 7-IN-1 SUITE",
            "A2DESKTOP MIRROR (DEMO)",
            "VERASDEDIT (HEX EDITOR)",
            "VERASDFORMAT (FAT32)",
        ]),
    ]
    iy = 72
    for hdr, col, lines in items:
        cv.rect(8, iy, 152, 9, col)
        cv.text_mini(12, iy + 2, hdr, 15)
        iy += 12
        for line in lines:
            cv.rect(10, iy + 1, 3, 3, col)
            cv.text_mini(16, iy, line, 5)
            iy += 9
        iy += 2

    # Right column: Launcher Features infobox
    rx, ry, rw, rh = 170, 56, 144, 160
    cv.rect(rx, ry, rw, rh, 2)
    cv.frame(rx, ry, rw, rh, 4)
    cv.rect(rx + 1, ry + 1, rw - 2, 13, 8)
    cv.text_mini(rx + 26, ry + 5, "LAUNCHER FEATURES", 15)

    feats = [
        ("DUAL THEMES", "DAY PARK / NIGHT NEON"),
        ("AUTO CLOCK",  "NO-SLOT CLOCK (6AM-6PM)"),
        ("VIDEO FX",    "4-BYTE CACHE WRITE"),
        ("DAY MUSIC",   "THE ENTERTAINER (PSG)"),
        ("NIGHT MUSIC", "OVER THE WAVES (WALTZ)"),
        ("CONTROLS",    "KEYBOARD + MOUSE CARD"),
        ("QUIT RETURN", "LC2 $D100 BACK TO MENU"),
        ("FREE SPACE",  "~8.9 MB ON 32 MB HDV"),
    ]
    fy = ry + 19
    for k, v in feats:
        cv.text_mini(rx + 5, fy, k, 7)
        cv.text_mini(rx + 5, fy + 7, v, 5)
        fy += 17
        if fy < ry + rh - 10:
            cv.hline(rx + 4, fy - 3, rw - 8, 3)

    # Repo URL line bottom-left
    cv.text_mini(8, 214, "GITHUB.COM/ANOMIXER/BEVERAGE", 7)

    cv.save_vera_and_preview(BUILD / "ABOUT2.RLE", BUILD / "about2_preview.png")


if __name__ == "__main__":
    BUILD.mkdir(parents=True, exist_ok=True)
    build_page1()
    build_page2()
    print("Generated ABOUT1.RLE & ABOUT2.RLE + previews")
