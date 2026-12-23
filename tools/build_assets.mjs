// Pure Node.js asset generator for BEVERAGE (BEyond VERA Gaming Experience)
// Generates src/assets.h with:
//   - Day Theme Park & Night Neon Arcade 256-color palettes (VERA 12-bit 0x0RGB)
//   - 64-char crisp 8x8 bitmap font (ASCII 32..95)
//   - 10 custom 24x24 8bpp attraction icons
//   - 16x16 hardware sprites: mouse pointer, biplane, balloon, gondola, sparkle

import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('src/assets.h');

// Convert #RRGGBB (8-bit) to VERA 12-bit 0x0RGB
function rgb12(r, g, b) {
  return ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
}
function hex(s) {
  const v = parseInt(s.replace('#', ''), 16);
  return rgb12((v >> 16) & 255, (v >> 8) & 255, v & 255);
}

// ---------------------------------------------------------------------------
// Palette indices (shared semantic layout so Day <-> Night swaps instantly!)
//   0      : transparent
//   1..15  : UI & core drawing colors
//   16..31 : Sky gradient (top to horizon)
//   32..39 : Far & near hills / ground
//   40..47 : Clouds (Day) / Stars & Moon glow (Night)
//   48..55 : Card frame / awning / panel
//   56..63 : Animated marquee lights (cycled!)
//   64..79 : Icon & sprite vivid colors
// ---------------------------------------------------------------------------
function makeDayPalette() {
  const p = new Uint16Array(256);
  // 1..15 UI core
  const ui = [
    '#000000', // 1 black
    '#FFFFFF', // 2 white
    '#1A2244', // 3 dark navy ink
    '#FFF6DE', // 4 cream
    '#FFE066', // 5 gold
    '#FF595E', // 6 carnival red
    '#1982C4', // 7 bright blue
    '#8AC926', // 8 lime green
    '#FF924C', // 9 warm orange
    '#6A4C93', // 10 royal purple
    '#00C2D1', // 11 turquoise
    '#C49A6C', // 12 wood tan
    '#6E4B2A', // 13 wood dark
    '#9CA3AF', // 14 silver gray
    '#4B5563', // 15 slate gray
  ];
  ui.forEach((c, i) => (p[1 + i] = hex(c)));

  // 16..31 Sky gradient (sunny sky blue -> pale horizon)
  for (let i = 0; i < 16; i++) {
    const t = i / 15;
    const r = Math.round(46 + t * 145);
    const g = Math.round(134 + t * 102);
    const b = Math.round(230 + t * 25);
    p[16 + i] = rgb12(r, g, b);
  }

  // 32..39 Hills & grass
  ['#2D8A4E', '#39A35B', '#4DBD68', '#7AD66E', '#1E6638', '#E5C687', '#D4A85A', '#9E7437'].forEach(
    (c, i) => (p[32 + i] = hex(c))
  );

  // 40..47 Clouds
  ['#FFFFFF', '#F0F7FF', '#DCEBFF', '#C2DCFA', '#FFFFFF', '#FFF4BD', '#FFE680', '#FFD24D'].forEach(
    (c, i) => (p[40 + i] = hex(c))
  );

  // 48..55 Card / panel / awning (bright cream park booth)
  ['#FFF8E7', '#FCECC9', '#F0D59B', '#E04848', '#22335A', '#D94343', '#122040', '#FFCF4D'].forEach(
    (c, i) => (p[48 + i] = hex(c))
  );

  // 56..63 Animated marquee / bunting lights
  ['#FFE066', '#FF595E', '#FFFFFF', '#4CC9F0', '#FFE066', '#8AC926', '#FFFFFF', '#FF924C'].forEach(
    (c, i) => (p[56 + i] = hex(c))
  );

  // 64..79 Extra vivid icon colors
  ['#FF2D55', '#FF9500', '#FFCC00', '#4CD964', '#5AC8FA', '#007AFF', '#5856D6', '#FF66CC',
   '#7B2CBF', '#2EC4B6', '#F4A261', '#E76F51', '#A8DADC', '#264653', '#1D3557', '#F1FAEE'].forEach(
    (c, i) => (p[64 + i] = hex(c))
  );

  // 80..95 Accent / dark shadow / selection
  p[80] = hex('#FFDD33'); // selection bright
  p[81] = hex('#FF7700'); // selection outer
  p[82] = hex('#2B580C'); // pine dark
  p[83] = hex('#4E8E2E'); // pine light
  p[84] = hex('#E03131'); // roof red
  p[85] = hex('#FFF5F5'); // roof stripe white
  p[86] = hex('#1C7ED6'); // water blue
  p[87] = hex('#74C0FC'); // water glint
  p[88] = hex('#343A40'); // dark outline
  p[89] = hex('#DEE2E6'); // soft gray
  p[90] = hex('#FFD43B'); // FM badge bg
  p[91] = hex('#1C7ED6'); // PSG badge bg
  p[92] = hex('#FF6B6B'); // banner bg
  p[93] = hex('#C92A2A'); // banner shadow
  p[94] = hex('#1E293B'); // info plaque bg
  p[95] = hex('#FFD43B'); // info plaque border
  return p;
}

function makeNightPalette() {
  const p = new Uint16Array(256);
  // 1..15 UI core
  const ui = [
    '#000000', '#FFFFFF', '#0D0B1F', '#F3F0FF', '#FFD166',
    '#FF2E88', '#33D9FF', '#39FF88', '#FF9F1C', '#A855F7',
    '#00F5D4', '#8B5E3C', '#4A2C1D', '#94A3B8', '#334155',
  ];
  ui.forEach((c, i) => (p[1 + i] = hex(c)));

  // 16..31 Night sky gradient (deep indigo -> twilight magenta)
  for (let i = 0; i < 16; i++) {
    const t = i / 15;
    const r = Math.round(8 + t * 58);
    const g = Math.round(8 + t * 18);
    const b = Math.round(32 + t * 76);
    p[16 + i] = rgb12(r, g, b);
  }

  // 32..39 Night hills & plaza
  ['#1B1638', '#261E4F', '#322666', '#453082', '#120E28', '#291D47', '#3B2861', '#1D1433'].forEach(
    (c, i) => (p[32 + i] = hex(c))
  );

  // 40..47 Stars & moon glow
  ['#FFFFFF', '#C4B5FD', '#93C5FD', '#67E8F9', '#FEF08A', '#FDE047', '#FACC15', '#E879F9'].forEach(
    (c, i) => (p[40 + i] = hex(c))
  );

  // 48..55 Card / panel / awning (sleek neon arcade booth)
  ['#15142E', '#1E1B42', '#2E2A5E', '#FF2E88', '#E0F7FF', '#00E5FF', '#090918', '#FFD166'].forEach(
    (c, i) => (p[48 + i] = hex(c))
  );

  // 56..63 Animated neon marquee lights
  ['#00F5FF', '#FF2E88', '#FFE600', '#FFFFFF', '#A855F7', '#39FF88', '#FF6B00', '#00F5FF'].forEach(
    (c, i) => (p[56 + i] = hex(c))
  );

  // 64..79 Extra vivid icon colors
  ['#FF2D55', '#FF9500', '#FFCC00', '#4CD964', '#5AC8FA', '#007AFF', '#5856D6', '#FF66CC',
   '#7B2CBF', '#2EC4B6', '#F4A261', '#E76F51', '#A8DADC', '#264653', '#1D3557', '#F1FAEE'].forEach(
    (c, i) => (p[64 + i] = hex(c))
  );

  // 80..95 Accent / selection
  p[80] = hex('#00F5FF'); // selection bright cyan
  p[81] = hex('#FF2E88'); // selection outer magenta
  p[82] = hex('#12183A'); // distant tower
  p[83] = hex('#252C5C'); // tower lit edge
  p[84] = hex('#B5179E'); // roof magenta
  p[85] = hex('#4CC9F0'); // roof stripe cyan
  p[86] = hex('#10102A'); // ground dark
  p[87] = hex('#FF2E88'); // ground neon reflection
  p[88] = hex('#080814'); // dark outline
  p[89] = hex('#CBD5E1'); // soft gray
  p[90] = hex('#FFD166'); // FM badge bg
  p[91] = hex('#00B4D8'); // PSG badge bg
  p[92] = hex('#1E1348'); // banner bg
  p[93] = hex('#FF2E88'); // banner shadow/border
  p[94] = hex('#0B0A1E'); // info plaque bg
  p[95] = hex('#00F5FF'); // info plaque border
  return p;
}

// ---------------------------------------------------------------------------
// Compact crisp 5x7 font packed into 8x8 bytes (ASCII 32..95)
// ---------------------------------------------------------------------------
const FONT_5X7 = {
  ' ': ['     ','     ','     ','     ','     ','     ','     '],
  '!': ['  #  ','  #  ','  #  ','  #  ','  #  ','     ','  #  '],
  '"': [' # # ',' # # ','     ','     ','     ','     ','     '],
  '#': [' # # ','#####',' # # ',' # # ','#####',' # # ','     '],
  '$': ['  #  ',' ####','# #  ',' ### ','  # #','#### ','  #  '],
  '%': ['##  #','## # ','  #  ',' #   ','# ## ','#  ##','     '],
  '&': [' ##  ','#  # ',' # # ','  #  ','# # #','#  # ',' ## #'],
  '\'':['  #  ','  #  ',' #   ','     ','     ','     ','     '],
  '(': ['   # ','  #  ',' #   ',' #   ',' #   ','  #  ','   # '],
  ')': [' #   ','  #  ','   # ','   # ','   # ','  #  ',' #   '],
  '*': ['     ',' # # ','  #  ','#####','  #  ',' # # ','     '],
  '+': ['     ','  #  ','  #  ','#####','  #  ','  #  ','     '],
  ',': ['     ','     ','     ','     ','  #  ','  #  ',' #   '],
  '-': ['     ','     ','     ','#####','     ','     ','     '],
  '.': ['     ','     ','     ','     ','     ',' ##  ',' ##  '],
  '/': ['    #','   # ','   # ','  #  ',' #   ',' #   ','#    '],
  '0': [' ### ','#   #','#  ##','# # #','##  #','#   #',' ### '],
  '1': ['  #  ',' ##  ','  #  ','  #  ','  #  ','  #  ',' ### '],
  '2': [' ### ','#   #','    #','  ## ',' #   ','#    ','#####'],
  '3': ['#### ','    #','    #',' ### ','    #','    #','#### '],
  '4': ['   # ','  ## ',' # # ','#  # ','#####','   # ','   # '],
  '5': ['#####','#    ','#### ','    #','    #','#   #',' ### '],
  '6': [' ### ','#    ','#    ','#### ','#   #','#   #',' ### '],
  '7': ['#####','    #','   # ','  #  ',' #   ',' #   ',' #   '],
  '8': [' ### ','#   #','#   #',' ### ','#   #','#   #',' ### '],
  '9': [' ### ','#   #','#   #',' ####','    #','    #',' ### '],
  ':': ['     ',' ##  ',' ##  ','     ',' ##  ',' ##  ','     '],
  ';': ['     ',' ##  ',' ##  ','     ','  #  ','  #  ',' #   '],
  '<': ['   # ','  #  ',' #   ','#    ',' #   ','  #  ','   # '],
  '=': ['     ','     ','#####','     ','#####','     ','     '],
  '>': [' #   ','  #  ','   # ','    #','   # ','  #  ',' #   '],
  '?': [' ### ','#   #','    #','  ## ','  #  ','     ','  #  '],
  '@': [' ### ','#   #','# ###','# # #','# ###','#    ',' ### '],
  'A': [' ### ','#   #','#   #','#####','#   #','#   #','#   #'],
  'B': ['#### ','#   #','#   #','#### ','#   #','#   #','#### '],
  'C': [' ####','#    ','#    ','#    ','#    ','#    ',' ####'],
  'D': ['#### ','#   #','#   #','#   #','#   #','#   #','#### '],
  'E': ['#####','#    ','#    ','#### ','#    ','#    ','#####'],
  'F': ['#####','#    ','#    ','#### ','#    ','#    ','#    '],
  'G': [' ####','#    ','#    ','# ###','#   #','#   #',' ####'],
  'H': ['#   #','#   #','#   #','#####','#   #','#   #','#   #'],
  'I': [' ### ','  #  ','  #  ','  #  ','  #  ','  #  ',' ### '],
  'J': ['  ###','   # ','   # ','   # ','#  # ','#  # ',' ##  '],
  'K': ['#   #','#  # ','# #  ','##   ','# #  ','#  # ','#   #'],
  'L': ['#    ','#    ','#    ','#    ','#    ','#    ','#####'],
  'M': ['#   #','## ##','# # #','#   #','#   #','#   #','#   #'],
  'N': ['#   #','##  #','# # #','#  ##','#   #','#   #','#   #'],
  'O': [' ### ','#   #','#   #','#   #','#   #','#   #',' ### '],
  'P': ['#### ','#   #','#   #','#### ','#    ','#    ','#    '],
  'Q': [' ### ','#   #','#   #','#   #','# # #','#  # ',' ## #'],
  'R': ['#### ','#   #','#   #','#### ','# #  ','#  # ','#   #'],
  'S': [' ####','#    ','#    ',' ### ','    #','    #','#### '],
  'T': ['#####','  #  ','  #  ','  #  ','  #  ','  #  ','  #  '],
  'U': ['#   #','#   #','#   #','#   #','#   #','#   #',' ### '],
  'V': ['#   #','#   #','#   #','#   #',' # # ',' # # ','  #  '],
  'W': ['#   #','#   #','#   #','#   #','# # #','## ##','#   #'],
  'X': ['#   #','#   #',' # # ','  #  ',' # # ','#   #','#   #'],
  'Y': ['#   #','#   #',' # # ','  #  ','  #  ','  #  ','  #  '],
  'Z': ['#####','    #','   # ','  #  ',' #   ','#    ','#####'],
  '[': [' ### ',' #   ',' #   ',' #   ',' #   ',' #   ',' ### '],
  '\\':['#    ',' #   ',' #   ','  #  ','   # ','   # ','    #'],
  ']': [' ### ','   # ','   # ','   # ','   # ','   # ',' ### '],
  '^': ['  #  ',' # # ','#   #','     ','     ','     ','     '],
  '_': ['     ','     ','     ','     ','     ','     ','#####'],
  '`': [' #   ','  #  ','     ','     ','     ','     ','     '],
  'a': ['     ','     ',' ### ','    #',' ####','#   #',' ####'],
  'b': ['#    ','#    ','#### ','#   #','#   #','#   #','#### '],
  'c': ['     ','     ',' ####','#    ','#    ','#    ',' ####'],
  'd': ['    #','    #',' ####','#   #','#   #','#   #',' ####'],
  'e': ['     ','     ',' ### ','#   #','#####','#    ',' ### '],
  'f': ['  ## ',' #   ','#### ',' #   ',' #   ',' #   ',' #   '],
  'g': ['     ',' ####','#   #','#   #',' ####','    #',' ### '],
  'h': ['#    ','#    ','#### ','#   #','#   #','#   #','#   #'],
  'i': ['  #  ','     ',' ##  ','  #  ','  #  ','  #  ',' ### '],
  'j': ['   # ','     ','  ## ','   # ','   # ','#  # ',' ##  '],
  'k': ['#    ','#    ','#  # ','# #  ','##   ','# #  ','#  # '],
  'l': [' ##  ','  #  ','  #  ','  #  ','  #  ','  #  ',' ### '],
  'm': ['     ','     ','## # ','# # #','# # #','#   #','#   #'],
  'n': ['     ','     ','#### ','#   #','#   #','#   #','#   #'],
  'o': ['     ','     ',' ### ','#   #','#   #','#   #',' ### '],
  'p': ['     ','#### ','#   #','#   #','#### ','#    ','#    '],
  'q': ['     ',' ####','#   #','#   #',' ####','    #','    #'],
  'r': ['     ','     ','# ## ','##  #','#    ','#    ','#    '],
  's': ['     ','     ',' ####','#    ',' ### ','    #','#### '],
  't': [' #   ',' #   ','#### ',' #   ',' #   ',' #  #','  ## '],
  'u': ['     ','     ','#   #','#   #','#   #','#  ##',' ## #'],
  'v': ['     ','     ','#   #','#   #','#   #',' # # ','  #  '],
  'w': ['     ','     ','#   #','#   #','# # #','# # #',' # # '],
  'x': ['     ','     ','#   #',' # # ','  #  ',' # # ','#   #'],
  'y': ['     ','     ','#   #','#   #',' ####','    #',' ### '],
  'z': ['     ','     ','#####','   # ','  #  ',' #   ','#####'],
};

const fontData = [];
for (let ch = 32; ch <= 122; ch++) {
  const rows = FONT_5X7[String.fromCharCode(ch)] || FONT_5X7[' '];
  for (let r = 0; r < 7; r++) {
    let b = 0;
    const row = rows[r] || '     ';
    for (let c = 0; c < 5; c++) {
      if (row[c] === '#') b |= 1 << (7 - c);
    }
    fontData.push(b);
  }
  fontData.push(0); // 8th row blank
}

// ---------------------------------------------------------------------------
// Pixel-art helpers for 24x24 icons and 16x16 sprites
// ---------------------------------------------------------------------------
function makeCanvas(w, h) {
  return {
    w, h, data: new Uint8Array(w * h),
    px(x, y, c) {
      x |= 0; y |= 0;
      if (x >= 0 && x < w && y >= 0 && y < h && c) this.data[y * w + x] = c;
    },
    rect(x, y, rw, rh, c) {
      for (let yy = y; yy < y + rh; yy++)
        for (let xx = x; xx < x + rw; xx++)
          this.px(xx, yy, c);
    },
    circle(cx, cy, r, c) {
      for (let yy = -r; yy <= r; yy++)
        for (let xx = -r; xx <= r; xx++)
          if (xx * xx + yy * yy <= r * r) this.px(cx + xx, cy + yy, c);
    },
    ring(cx, cy, r, c) {
      for (let yy = -r; yy <= r; yy++)
        for (let xx = -r; xx <= r; xx++) {
          const d = xx * xx + yy * yy;
          if (d <= r * r && d >= (r - 1) * (r - 1)) this.px(cx + xx, cy + yy, c);
        }
    }
  };
}

// 10 attraction icons (24x24)
function buildIcons() {
  const icons = [];

  // 0: Time Pilot (biplane in blue sky)
  {
    const g = makeCanvas(24, 24);
    g.rect(0, 0, 24, 24, 69);
    g.rect(2, 3, 5, 2, 2); g.rect(16, 17, 6, 2, 2);
    // Wings
    g.rect(5, 7, 14, 3, 6); g.rect(6, 6, 12, 1, 2);
    // Fuselage
    g.rect(9, 4, 6, 15, 5); g.rect(10, 5, 4, 13, 66);
    // Tail & cockpit
    g.rect(8, 17, 8, 2, 6); g.rect(10, 9, 4, 3, 1);
    // Propeller
    g.rect(8, 2, 8, 2, 14); g.rect(11, 1, 2, 2, 2);
    icons.push(g.data);
  }

  // 1: Mine Rescue / H.E.R.O. (cave + jetpack hero)
  {
    const g = makeCanvas(24, 24);
    g.rect(0, 0, 24, 24, 13);
    g.rect(0, 0, 4, 24, 15); g.rect(20, 0, 4, 24, 15);
    g.rect(0, 19, 24, 5, 65); g.rect(2, 20, 20, 2, 66); // lava
    // Propeller hat
    g.rect(6, 3, 12, 2, 2); g.rect(11, 4, 2, 2, 5);
    // Helmet & visor
    g.circle(12, 8, 3, 6); g.rect(10, 7, 5, 2, 5);
    // Suit & jetpack
    g.rect(9, 11, 6, 5, 7); g.rect(6, 11, 3, 5, 14);
    // Laser beam
    g.rect(15, 8, 5, 1, 2); g.rect(15, 9, 4, 1, 66);
    // Legs
    g.rect(9, 16, 2, 3, 1); g.rect(13, 16, 2, 3, 1);
    icons.push(g.data);
  }

  // 2: Alter Ego (split twin world)
  {
    const g = makeCanvas(24, 24);
    g.rect(0, 0, 24, 12, 70); g.rect(0, 12, 24, 12, 1);
    g.rect(0, 11, 24, 2, 5); // mirror line
    // Top hero (cyan/white)
    g.circle(9, 4, 2, 2); g.rect(7, 6, 4, 4, 68);
    // Bottom alter ego (pink/gold)
    g.circle(15, 19, 2, 64); g.rect(13, 14, 4, 4, 71);
    // Collectibles
    g.circle(18, 5, 2, 5); g.circle(6, 18, 2, 8);
    icons.push(g.data);
  }

  // 3: Freegemas (sparkling diamond gem)
  {
    const g = makeCanvas(24, 24);
    g.rect(0, 0, 24, 24, 10);
    // Diamond shape
    for (let y = 0; y < 16; y++) {
      const w = y < 5 ? 4 + y * 2 : 14 - (y - 5) * 1.25;
      const hw = Math.round(w);
      g.rect(12 - hw, 4 + y, hw * 2, 1, y < 5 ? 68 : 7);
    }
    // Facet highlights
    g.rect(8, 5, 8, 2, 2); g.rect(10, 7, 4, 4, 68);
    g.rect(6, 9, 2, 2, 2); g.rect(17, 5, 1, 3, 2); g.rect(16, 6, 3, 1, 2);
    // Little red gem
    g.circle(5, 19, 2, 64); g.circle(19, 19, 2, 67);
    icons.push(g.data);
  }

  // 4: Othello (green board + B/W discs)
  {
    const g = makeCanvas(24, 24);
    g.rect(0, 0, 24, 24, 32);
    // Grid lines
    for (let i = 0; i <= 24; i += 8) {
      g.rect(i, 0, 1, 24, 36);
      g.rect(0, i, 24, 1, 36);
    }
    g.circle(4, 4, 3, 2); g.circle(12, 12, 3, 2);
    g.circle(12, 4, 3, 1); g.circle(4, 12, 3, 1);
    g.circle(20, 12, 3, 2); g.circle(12, 20, 3, 1);
    g.circle(20, 20, 3, 2);
    icons.push(g.data);
  }

  // 5: Melodius (94-track ZSM synth keyboard)
  {
    const g = makeCanvas(24, 24);
    g.rect(0, 0, 24, 24, 70);
    // Musical note on top
    g.rect(10, 2, 2, 8, 5); g.rect(12, 2, 6, 2, 5); g.rect(16, 2, 2, 7, 5);
    g.circle(9, 10, 2, 5); g.circle(15, 9, 2, 5);
    // Piano keys
    g.rect(2, 14, 20, 8, 2);
    for (let x = 5; x < 21; x += 4) g.rect(x, 14, 2, 5, 1);
    for (let x = 2; x < 22; x += 4) g.rect(x, 14, 1, 8, 15);
    icons.push(g.data);
  }

  // 6: Jukebox (retro arched jukebox)
  {
    const g = makeCanvas(24, 24);
    g.rect(0, 0, 24, 24, 78);
    // Arch
    g.circle(12, 10, 9, 6);
    g.rect(3, 10, 18, 12, 6);
    g.circle(12, 10, 7, 5);
    g.rect(5, 10, 14, 10, 11);
    // Grille bars
    g.rect(7, 13, 10, 1, 5); g.rect(7, 15, 10, 1, 5); g.rect(7, 17, 10, 1, 5);
    // Vinyl record center
    g.circle(12, 9, 4, 1); g.circle(12, 9, 1, 64);
    icons.push(g.data);
  }

  // 7: veratest (7-in-1 rainbow bars + star)
  {
    const g = makeCanvas(24, 24);
    const cols = [64, 65, 66, 67, 68, 69, 70, 71];
    for (let i = 0; i < 8; i++) g.rect(i * 3, 0, 3, 24, cols[i]);
    g.circle(12, 12, 6, 1);
    g.ring(12, 12, 6, 2);
    g.px(12, 9, 5); g.rect(11, 10, 3, 5, 5); g.rect(9, 11, 7, 2, 5);
    icons.push(g.data);
  }

  // 8: A2DeskTop (classic desktop window)
  {
    const g = makeCanvas(24, 24);
    g.rect(0, 0, 24, 24, 14);
    // Checker dither border
    for (let y = 0; y < 24; y++)
      for (let x = 0; x < 24; x++)
        if (((x + y) & 1) === 0) g.px(x, y, 2);
    // Window
    g.rect(3, 4, 18, 16, 2);
    g.rect(3, 4, 18, 1, 1); g.rect(3, 19, 18, 1, 1);
    g.rect(3, 4, 1, 16, 1); g.rect(20, 4, 1, 16, 1);
    // Titlebar
    g.rect(4, 5, 16, 3, 1);
    g.rect(5, 6, 2, 1, 2); g.rect(9, 6, 9, 1, 2);
    // Folder icon inside
    g.rect(6, 11, 4, 1, 5); g.rect(6, 12, 8, 5, 5);
    g.rect(15, 12, 3, 5, 7);
    icons.push(g.data);
  }

  // 9: SD Tools (SD card + wrench stripe)
  {
    const g = makeCanvas(24, 24);
    g.rect(0, 0, 24, 24, 15);
    // SD card body
    g.rect(5, 3, 14, 18, 1);
    g.rect(5, 3, 4, 3, 15); // chamfer
    // Gold contacts
    for (let x = 8; x < 18; x += 2) g.rect(x, 4, 1, 3, 5);
    // Label
    g.rect(7, 9, 10, 9, 7);
    g.rect(8, 11, 8, 2, 2);
    g.rect(8, 14, 5, 2, 5);
    icons.push(g.data);
  }

  return icons;
}

// ---------------------------------------------------------------------------
// Hardware sprites (16x16 8bpp)
// ---------------------------------------------------------------------------
function buildSprites() {
  const sprites = {};

  // 0: Mouse pointer hand/arrow (white with dark outline & bright tip)
  {
    const g = makeCanvas(16, 16);
    const art = [
      '11              ',
      '121             ',
      '1221            ',
      '12221           ',
      '122221          ',
      '1222221         ',
      '12222221        ',
      '122222221       ',
      '1222222221      ',
      '1222211111      ',
      '1221221         ',
      '121 1221        ',
      '11  1221        ',
      '     1221       ',
      '     111        ',
      '                ',
    ];
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        if (art[y][x] === '1') g.px(x, y, 1);
        else if (art[y][x] === '2') g.px(x, y, 2);
      }
    g.px(1, 1, 5);
    sprites.cursor = g.data;
  }

  // 1: Tiny Time Pilot Biplane flying right
  {
    const g = makeCanvas(16, 16);
    g.rect(3, 7, 9, 3, 5);    // fuselage
    g.rect(6, 4, 3, 9, 6);    // wings
    g.rect(1, 5, 2, 5, 6);    // tail
    g.rect(12, 6, 1, 5, 2);   // propeller blur
    g.rect(5, 6, 2, 2, 11);   // cockpit
    g.px(10, 8, 2);
    sprites.plane = g.data;
  }

  // 2: Hot-air balloon
  {
    const g = makeCanvas(16, 16);
    g.circle(8, 6, 5, 6);
    g.rect(6, 2, 4, 8, 5);
    g.rect(7, 1, 2, 10, 2);
    g.rect(7, 11, 1, 2, 14); g.rect(9, 11, 1, 2, 14);
    g.rect(6, 13, 4, 2, 12);
    sprites.balloon = g.data;
  }

  // 3: Sparkle star
  {
    const g = makeCanvas(16, 16);
    g.rect(7, 2, 2, 12, 5);
    g.rect(2, 7, 12, 2, 5);
    g.rect(5, 5, 6, 6, 2);
    g.px(7, 7, 2);
    sprites.sparkle = g.data;
  }

  // 4: Ferris wheel gondola
  {
    const g = makeCanvas(16, 16);
    g.rect(7, 1, 2, 3, 14);
    g.rect(4, 4, 8, 7, 6);
    g.rect(5, 5, 6, 3, 11);
    g.rect(3, 4, 10, 2, 5);
    g.rect(5, 11, 6, 1, 13);
    sprites.gondola = g.data;
  }

  return sprites;
}

function fmtArray(name, type, arr, perLine = 16) {
  let s = `static const ${type} ${name}[${arr.length}] = {\n`;
  for (let i = 0; i < arr.length; i += perLine) {
    const slice = Array.from(arr.slice(i, i + perLine))
      .map((v) => '0x' + v.toString(16).padStart(type === 'uint16_t' ? 4 : 2, '0'))
      .join(', ');
    s += `    ${slice}${i + perLine < arr.length ? ',' : ''}\n`;
  }
  s += '};\n\n';
  return s;
}

const dayPal = makeDayPalette();
const nightPal = makeNightPalette();
const icons = buildIcons();
const sprites = buildSprites();

let out = '/* Auto-generated by tools/build_assets.mjs — do not edit by hand. */\n';
out += '#ifndef BEVERAGE_ASSETS_H\n#define BEVERAGE_ASSETS_H\n#include <stdint.h>\n\n';
out += fmtArray('pal_day', 'uint16_t', dayPal, 8);
out += fmtArray('pal_night', 'uint16_t', nightPal, 8);
out += fmtArray('font_5x7', 'uint8_t', fontData, 16);

const flatIcons = new Uint8Array(icons.length * 24 * 24);
icons.forEach((ic, idx) => flatIcons.set(ic, idx * 24 * 24));
out += fmtArray('icon_data', 'uint8_t', flatIcons, 24);

out += fmtArray('spr_cursor', 'uint8_t', sprites.cursor, 16);
out += fmtArray('spr_plane', 'uint8_t', sprites.plane, 16);
out += fmtArray('spr_balloon', 'uint8_t', sprites.balloon, 16);
out += fmtArray('spr_sparkle', 'uint8_t', sprites.sparkle, 16);
out += fmtArray('spr_gondola', 'uint8_t', sprites.gondola, 16);
out += '#endif\n';

fs.writeFileSync(OUT, out);
console.log(`Generated ${OUT} (${out.length} bytes)`);
