/* BEVERAGE — BEyond VERA Gaming Experience
 * Theme-park style graphical launcher for Apple II + VERA.
 * Features:
 *   - 320x240 8bpp VERA graphics + 128-sprite-capable animated park scene
 *   - Two instant-switchable themes: DAY (Sunny Park) & NIGHT (Neon Arcade)
 *   - Hardware sprite animations: Ferris wheel gondolas, flying biplane,
 *     floating hot-air balloons, twinkling selection sparkles, mouse pointer
 *   - Palette-cycled marquee lights
 *   - Cheerful VERA PSG background arpeggio loop (adapts mood to Day / Night)
 *   - Dual controls: Keyboard (Arrows/WASD/Enter/T/M/Q) + Apple Mouse Card
 *   - Runtime VERA slot 2/4 auto-detect + YM2151 FM /DEVICE SELECT probe
 *   - ProDOS $0300 chain-loader trampoline for all bundled apps
 */

#include <stdint.h>
#include "assets.h"
#include "mouse.h"

/* -------------------------------------------------------------------------
 * ProDOS MLI externs (src/mli.s)
 * ------------------------------------------------------------------------- */
extern uint8_t mli_open_params[6];
extern uint8_t mli_close_params[2];
extern uint8_t mli_read_params[8];
extern uint8_t mli_prefix_params[3];

extern uint8_t mli_open(void);
extern uint8_t mli_close(void);
extern uint8_t mli_read(void);
extern uint8_t mli_get_prefix(void);
extern uint8_t mli_set_prefix(void);
extern uint8_t mli_get_time(void);
extern void mli_chain_to_2000(uint8_t refnum);
extern void mli_install_quit_handler(void);
extern void mli_quit(void);

/* Fast 65C02 RLE decoder (src/rle.s) */
extern uint8_t rle_ptr_lo, rle_ptr_hi, rle_avail_lo, rle_avail_hi;
extern uint8_t rle_ref, rle_eof, rle_slot_hi, rle_status;
extern void rle_decode_to_vram(void);

/* -------------------------------------------------------------------------
 * Apple II hardware registers
 * ------------------------------------------------------------------------- */
#define KBD_DATA   (*(volatile uint8_t *)0xC000)
#define KBD_STROBE (*(volatile uint8_t *)0xC010)

/* -------------------------------------------------------------------------
 * VERA runtime base (Slot 2 = $C200, Slot 4 = $C400)
 * Absolute self-patched DATA0/reg write avoids NMOS 6502 dummy reads.
 * ------------------------------------------------------------------------- */
uint8_t vera_slot = 2;
static uint8_t vera_hi   = 0xC2;
static uint8_t fm_present = 0;

static inline void vreg_w(uint8_t reg, uint8_t val) {
    ((volatile uint8_t *)((uint16_t)vera_hi << 8))[reg] = val;
}
static inline uint8_t vreg_r(uint8_t reg) {
    return ((volatile uint8_t *)((uint16_t)vera_hi << 8))[reg];
}

/* Set VRAM address with auto-increment = +1 (bit 4 = 1 -> 0x10) */
static __attribute__((noinline)) void vera_set_addr(uint32_t addr, uint8_t inc) {
    vreg_w(0x05, 0x00); /* CTRL = ADDR0, DCSEL=0 */
    vreg_w(0x00, (uint8_t)(addr & 0xFF));
    vreg_w(0x01, (uint8_t)((addr >> 8) & 0xFF));
    vreg_w(0x02, (uint8_t)(((addr >> 16) & 0x01) | (inc << 4)));
}

static inline void vdata0(uint8_t v) {
    ((volatile uint8_t *)((uint16_t)vera_hi << 8))[0x03] = v;
}

/* Probe whether a real VERA card answers in slot `s` (2 or 4).
 * Matches Time Pilot's loader.c probe: verifies CTRL toggle + VRAM readback. */
static uint8_t probe_vera_slot(uint8_t s) {
    volatile uint8_t *r = (volatile uint8_t *)((uint16_t)(0xC0 | s) << 8);
    r[5] = 1;
    if (r[5] != 1) return 0;
    r[5] = 0;
    if (r[5] != 0) return 0;
    r[0] = 0; r[1] = 0; r[2] = 0;
    r[3] = 222;
    r[0] = 0; r[1] = 0; r[2] = 0;
    if (r[3] != 222) return 0;
    r[3] = 111;
    r[0] = 0; r[1] = 0; r[2] = 0;
    return r[3] == 111;
}

/* YM2151 /DEVICE SELECT BUSY probe (matches veratest / freegemas) */
static uint8_t probe_fm_chip(uint8_t slot) {
    uint16_t reg_addr  = (uint16_t)(0xC080 + (slot << 4));
    uint16_t data_addr = reg_addr + 1;
    volatile uint8_t *ym_reg  = (volatile uint8_t *)reg_addr;
    volatile uint8_t *ym_data = (volatile uint8_t *)data_addr;
    uint16_t i;

    if ((*ym_data) & 0x7C) return 0; /* reserved bits 2..6 must be 0 */
    for (i = 0; i < 4096; i++) {
        if (((*ym_data) & 0x80) == 0) break;
    }
    if (i == 4096) return 0;

    *ym_reg  = 0x14; /* timer control: reset both flags */
    *ym_data = 0x30;
    if (((*ym_data) & 0x80) == 0) return 0; /* BUSY must assert immediately */

    for (i = 0; i < 4096; i++) {
        uint8_t st = *ym_data;
        if (st == 0) return 1;      /* BUSY cleared cleanly */
        if (st != 0x80) return 0;
    }
    return 0;
}

/* -------------------------------------------------------------------------
 * VERA Memory Map (128 KB VRAM)
 *   $00000 - $12BFF : 320x240 8bpp bitmap (76,800 bytes)
 *   $13000 - $13BFF : Hardware sprites (5 x 256 bytes = 1,280 bytes)
 *   $1F9C0 - $1F9FF : PSG registers
 *   $1FA00 - $1FBFF : Palette (256 x 2 bytes)
 *   $1FC00 - $1FFFF : Sprite attribute table (128 x 8 bytes)
 * ------------------------------------------------------------------------- */
#define VRAM_BITMAP   0x00000UL
#define VRAM_SPR_CUR  0x13000UL  /* 16x16 8bpp = 256 bytes each */
#define VRAM_SPR_PLN  0x13100UL
#define VRAM_SPR_BAL  0x13200UL
#define VRAM_SPR_SPK  0x13300UL
#define VRAM_SPR_GON   0x13400UL
#define VRAM_MUS_DAY   0x13500UL /* DAY.PSG stream (up to 19 KB) */
#define VRAM_MUS_NIGHT 0x18000UL /* NIGHT.PSG stream (up to 31 KB) */
#define VRAM_PSG       0x1F9C0UL
#define VRAM_PAL      0x1FA00UL
#define VRAM_SAT      0x1FC00UL

static void load_palette(uint8_t night) {
    const uint16_t *pal = night ? pal_night : pal_day;
    vera_set_addr(VRAM_PAL, 1);
    for (uint16_t i = 0; i < 256; i++) {
        vdata0((uint8_t)(pal[i] & 0xFF));
        vdata0((uint8_t)((pal[i] >> 8) & 0x0F));
    }
}

static void cycle_marquee(uint8_t night, uint8_t step) {
    const uint16_t *pal = night ? pal_night : pal_day;
    vera_set_addr(VRAM_PAL + 56 * 2, 1);
    for (uint8_t i = 0; i < 8; i++) {
        uint16_t c = pal[56 + ((i + step) & 7)];
        vdata0((uint8_t)(c & 0xFF));
        vdata0((uint8_t)((c >> 8) & 0x0F));
    }
}

static void upload_sprite_data(uint32_t addr, const uint8_t *src) {
    vera_set_addr(addr, 1);
    for (uint16_t i = 0; i < 256; i++) vdata0(src[i]);
}

static __attribute__((noinline)) void set_sprite(uint8_t idx, uint32_t addr, int16_t x, int16_t y, uint8_t z, uint8_t flip) {
    uint16_t ap = (uint16_t)(addr >> 5);
    vera_set_addr(VRAM_SAT + (uint32_t)idx * 8, 1);
    vdata0((uint8_t)(ap & 0xFF));
    vdata0((uint8_t)(((ap >> 8) & 0x0F) | 0x80)); /* 8bpp mode */
    vdata0((uint8_t)(x & 0xFF));
    vdata0((uint8_t)((x >> 8) & 0x03));
    vdata0((uint8_t)(y & 0xFF));
    vdata0((uint8_t)((y >> 8) & 0x03));
    vdata0((uint8_t)((z << 2) | (flip & 0x03)));
    vdata0(0x50); /* 16x16 (H=1, W=1) */
}

static void hide_sprite(uint8_t idx) {
    vera_set_addr(VRAM_SAT + (uint32_t)idx * 8 + 6, 1);
    vdata0(0x00); /* Z=0 hides sprite */
}

static void psg_silence(void) {
    vera_set_addr(VRAM_PSG, 1);
    for (uint8_t i = 0; i < 64; i++) vdata0(0);
}

/* VERA FX hardware acceleration helpers (DCSEL=2 FX_CTRL, DCSEL=6 FX_CACHE).
 * Cache-write mode writes 4 pixels per single STA DATA0 (4-byte burst). */
static __attribute__((noinline)) void vdata0_write_n(uint16_t n, uint8_t v) {
    if (vera_hi == 0xC2) {
        while (n--) *(volatile uint8_t *)0xC203 = v;
    } else {
        while (n--) *(volatile uint8_t *)0xC403 = v;
    }
}

static void vera_fx_cache_set(uint8_t c) {
    vreg_w(0x05, 0x0C); /* DCSEL=6, ADDRSEL=0 */
    vreg_w(0x09, c);
    vreg_w(0x0A, c);
    vreg_w(0x0B, c);
    vreg_w(0x0C, c);
    vreg_w(0x05, 0x00);
}

/* Fast row base address: y * 320 == (y << 8) + (y << 6), avoiding 32-bit multiply */
static inline uint32_t bm_row_addr(int16_t y) {
    uint32_t uy = (uint32_t)(uint16_t)y;
    return (uy << 8) + (uy << 6);
}

static inline volatile uint8_t *vera_base(void) {
    return (vera_hi == 0xC2) ? (volatile uint8_t *)0xC200 : (volatile uint8_t *)0xC400;
}

static inline void vset_addr_fast(volatile uint8_t *base, uint32_t addr, uint8_t inc) {
    base[0x05] = 0x00;
    base[0x00] = (uint8_t)(addr & 0xFF);
    base[0x01] = (uint8_t)((addr >> 8) & 0xFF);
    base[0x02] = (uint8_t)(((addr >> 16) & 0x01) | (inc << 4));
}

/* -------------------------------------------------------------------------
 * Bitmap drawing primitives (320x240 8bpp, VERA FX 4-byte cache accelerated)
 * ------------------------------------------------------------------------- */
static void bm_hline_addr(volatile uint8_t *base, uint32_t addr, int16_t x, int16_t w, uint8_t c) {
    if (w < 8) {
        vset_addr_fast(base, addr, 1);
        vdata0_write_n((uint16_t)w, c);
        return;
    }

    uint8_t lead = (uint8_t)((4 - (x & 3)) & 3);
    if (lead) {
        vset_addr_fast(base, addr, 1);
        vdata0_write_n(lead, c);
        addr += lead;
        w -= lead;
    }

    uint16_t quads = (uint16_t)(w >> 2);
    if (quads) {
        base[0x05] = 0x04; /* DCSEL=2 */
        base[0x09] = 0x40; /* cache_write enable */
        vset_addr_fast(base, addr, 3); /* inc=3 -> +4 bytes per DATA0 write */
        vdata0_write_n(quads, 0x00); /* mask 0x00 = write all 4 cached bytes */
        base[0x05] = 0x04;
        base[0x09] = 0x00;
        base[0x05] = 0x00;
        addr += ((uint32_t)quads << 2);
    }

    uint8_t tail = (uint8_t)(w & 3);
    if (tail) {
        vset_addr_fast(base, addr, 1);
        vdata0_write_n(tail, c);
    }
}

static __attribute__((noinline)) void bm_hline(int16_t x, int16_t y, int16_t w, uint8_t c) {
    if (y < 0 || y >= 240 || w <= 0) return;
    if (x < 0) { w += x; x = 0; }
    if (x + w > 320) w = 320 - x;
    if (w <= 0) return;
    volatile uint8_t *base = vera_base();
    if (w >= 8) vera_fx_cache_set(c);
    bm_hline_addr(base, bm_row_addr(y) + (uint32_t)x, x, w, c);
}

static __attribute__((noinline)) void bm_rect(int16_t x, int16_t y, int16_t w, int16_t h, uint8_t c) {
    if (w <= 0 || h <= 0) return;
    if (x < 0) { w += x; x = 0; }
    if (x + w > 320) w = 320 - x;
    if (y < 0) { h += y; y = 0; }
    if (y + h > 240) h = 240 - y;
    if (w <= 0 || h <= 0) return;
    volatile uint8_t *base = vera_base();
    if (w >= 8) vera_fx_cache_set(c);
    uint32_t addr = bm_row_addr(y) + (uint32_t)x;
    for (int16_t r = 0; r < h; r++) {
        bm_hline_addr(base, addr, x, w, c);
        addr += 320;
    }
}

static __attribute__((noinline)) void bm_frame(int16_t x, int16_t y, int16_t w, int16_t h, uint8_t c) {
    bm_hline(x, y, w, c);
    bm_hline(x, y + h - 1, w, c);
    volatile uint8_t *base = vera_base();
    uint32_t addr = bm_row_addr(y + 1) + (uint32_t)x;
    uint16_t rw = (uint16_t)(w - 1);
    for (int16_t r = 1; r < h - 1; r++) {
        vset_addr_fast(base, addr, 0);
        base[0x03] = c;
        vset_addr_fast(base, addr + rw, 0);
        base[0x03] = c;
        addr += 320;
    }
}

static __attribute__((noinline)) void bm_char(int16_t x, int16_t y, char ch, uint8_t fg, uint8_t bg) {
    if (ch < 32 || ch > 122) ch = ' ';
    const uint8_t *g = &font_5x7[(uint8_t)(ch - 32) * 8];
    volatile uint8_t *base = vera_base();
    uint32_t row_addr = bm_row_addr(y) + (uint32_t)x;
    for (uint8_t r = 0; r < 7; r++) {
        uint8_t bits = g[r];
        if (bits || bg) {
            if (bg) {
                vset_addr_fast(base, row_addr, 1);
                for (uint8_t mask = 0x80; mask != 0x02; mask >>= 1) {
                    base[0x03] = (bits & mask) ? fg : bg;
                }
            } else {
                for (uint8_t c = 0; c < 5; c++) {
                    if (bits & (0x80 >> c)) {
                        uint32_t a = row_addr + c;
                        base[0x00] = (uint8_t)(a & 0xFF);
                        base[0x01] = (uint8_t)((a >> 8) & 0xFF);
                        base[0x02] = (uint8_t)((a >> 16) & 0x01);
                        base[0x03] = fg;
                    }
                }
            }
        }
        row_addr += 320;
    }
}

static __attribute__((noinline)) void bm_text(int16_t x, int16_t y, const char *s, uint8_t fg, uint8_t bg) {
    while (*s) {
        bm_char(x, y, *s++, fg, bg);
        x += 6;
    }
}

static void bm_text_shadow(int16_t x, int16_t y, const char *s, uint8_t fg, uint8_t sh) {
    bm_text(x + 1, y + 1, s, sh, 0);
    bm_text(x, y, s, fg, 0);
}

/* -------------------------------------------------------------------------
 * Attraction Catalog (10 Park Booths, 2 rows x 5 columns)
 * ------------------------------------------------------------------------- */
typedef struct {
    const char *label;     /* full name line 1 */
    const char *label2;    /* optional full name line 2 (NULL if 1 line) */
    const char *title;     /* full plaque title */
    const char *desc;      /* short plaque description */
    const char *dir;       /* ProDOS path under /BEVERAGE/ */
    const char *sys_file;  /* SYS file to chain-load */
    uint8_t icon_id;
    uint8_t flags;         /* bit0=FM, bit1=PSG/PCM, bit2=MOUSE, bit3=SUBMENU */
} Attraction;

#define F_FM    0x01
#define F_PSG   0x02
#define F_MOUSE 0x04
#define F_SDMEN 0x08

static const Attraction apps[10] = {
    { "Time",      "Pilot",   "Time Pilot (1982)",      "Konami arcade port  128 sprites",
      "/BEVERAGE/TIMEPILOT/", "TPILOT.SYSTEM",  0, F_PSG },
    { "Mine",      "Rescue",  "Mine Rescue (H.E.R.O.)", "10 caves  scrolling  FM+PSG",
      "/BEVERAGE/HERO/",      "BASIC.SYSTEM",   1, F_FM | F_PSG },
    { "Alter Ego", 0,         "Alter Ego",              "26 levels  NES homebrew port",
      "/BEVERAGE/ALTEREGO/",  "BASIC.SYSTEM",   2, F_PSG },
    { "FreeGemas", 0,         "FreeGemas",              "Match-3  PCM/PSG  mouse ready",
      "/BEVERAGE/FREEGEMAS/", "FREEGEM.SYSTEM", 3, F_PSG | F_MOUSE },
    { "Othello",   0,         "CX16-Othello",           "Reversi  AI + FM/PCM + mouse",
      "/BEVERAGE/OTHELLO/",   "BASIC.SYSTEM",   4, F_FM | F_PSG | F_MOUSE },
    { "Melodius",  0,         "Melodius ZSM (94)",      "94 tracks  YM2151 FM+PSG+PCM",
      "/BEVERAGE/MELODIUS/",  "BASIC.SYSTEM",   5, F_FM | F_PSG },
    { "Jukebox",   0,         "VeraMusic Jukebox",      "6-track PSG + 8kHz PCM player",
      "/BEVERAGE/JUKEBOX/",   "BASIC.SYSTEM",   6, F_PSG },
    { "VeraTest",  0,         "VeraTest 7-in-1",        "Mode7 Sprites Matrix Sonic FM",
      "/BEVERAGE/VERATEST/",  "BASIC.SYSTEM",   7, F_FM | F_PSG },
    { "A2DeskTop", 0,         "A2DeskTop VERA Mirror (Demo)", "Demo: 560x192 DHGR -> 640x480",
      "/BEVERAGE/A2DMIRROR/", "DESKTOP.SYSTEM", 8, F_MOUSE },
    { "SD",        "Toolkit", "VERA SD Toolkit",        "Hex sector edit / FAT32 format",
      "/BEVERAGE/VERASDEDIT/","BASIC.SYSTEM",   9, F_SDMEN },
};

/* Card geometry: 5 columns x 2 rows (leaves full top-right sky clear for Ferris wheel) */
#define CARD_W   58
#define CARD_H   55
#define GRID_X0  7
#define GRID_GAP 4
#define ROW0_Y   64
#define ROW1_Y   125

/* Top banner, Theme pill, and unobstructed Ferris wheel geometry */
#define BANNER_X 8
#define BANNER_Y 10
#define BANNER_W 190
#define BANNER_H 24

#define THEME_X  204
#define THEME_Y  11
#define THEME_W  50
#define THEME_H  15

#define WHEEL_CX 290
#define WHEEL_CY 32
#define WHEEL_R  18

/* Top-right Help / About (?) button hitbox (above Ferris wheel rim at y=14) */
#define HELP_X   304
#define HELP_Y   1
#define HELP_W   14
#define HELP_H   12

/* Fast 32-entry sine lookup (-16..+16) for Ferris wheel gondolas & balloons */
static const int8_t sin32[32] = {
     0,  3,  6,  9, 11, 13, 15, 16,
    16, 16, 15, 13, 11,  9,  6,  3,
     0, -3, -6, -9,-11,-13,-15,-16,
   -16,-16,-15,-13,-11, -9, -6, -3
};

static uint8_t cur_theme = 0; /* 0 = DAY, 1 = NIGHT */
static uint8_t sel_idx   = 0;
static uint8_t prev_sel  = 0xFF;
static uint8_t muted     = 0;
static uint8_t sd_menu_open = 0;
static uint8_t sd_sel    = 0;

/* -------------------------------------------------------------------------
 * Background & UI Scene Drawing
 * ------------------------------------------------------------------------- */
static void card_xy(uint8_t idx, int16_t *cx, int16_t *cy) {
    uint8_t col = idx % 5;
    uint8_t row = idx / 5;
    *cx = GRID_X0 + (int16_t)col * (CARD_W + GRID_GAP);
    *cy = (row == 0) ? ROW0_Y : ROW1_Y;
}

static void draw_card_border(uint8_t idx, uint8_t selected) {
    int16_t x, y;
    card_xy(idx, &x, &y);
    uint8_t bcol = selected ? 80 : 50;
    bm_frame(x, y, CARD_W, CARD_H, bcol);
    bm_frame(x - 1, y - 1, CARD_W + 2, CARD_H + 2, selected ? 81 : 32);

    /* Update label color directly over booth background color 48
     * (Day: crimson #C92A2A on cream #FFF8E7; Night: gold #FFD166 on dark indigo) */
    uint8_t fg = selected ? (cur_theme ? 5 : 93) : 52;
    uint8_t l = 0;
    while (apps[idx].label[l]) l++;
    int16_t tx = x + (CARD_W - (int16_t)l * 6) / 2;
    if (apps[idx].label2) {
        bm_text(tx, y + 36, apps[idx].label, fg, 48);
        uint8_t l2 = 0;
        while (apps[idx].label2[l2]) l2++;
        int16_t tx2 = x + (CARD_W - (int16_t)l2 * 6) / 2;
        bm_text(tx2, y + 45, apps[idx].label2, fg, 48);
    } else {
        bm_text(tx, y + 41, apps[idx].label, fg, 48);
    }
}

static void draw_info_plaque(uint8_t idx) {
    /* Only clear & redraw the dynamic upper area (title, badges, description).
     * Border, divider line (y=217), and ARROWS...Q:QUIT bar stay untouched! */
    const Attraction *a = &apps[idx];
    int16_t px = 8, py = 186, pw = 304;
    bm_rect(px + 1, py + 1, pw - 2, 29, 94);

    /* Title */
    bm_text_shadow(px + 8, py + 7, a->title, 5, 1);

    /* Feature badges (right aligned) */
    int16_t bx = px + pw - 8;
    if (a->flags & F_MOUSE) {
        bx -= 34;
        bm_rect(bx, py + 6, 32, 9, 8);
        bm_text(bx + 2, py + 7, "MOUSE", 1, 0);
        bx -= 3;
    }
    if (a->flags & F_FM) {
        bx -= 20;
        bm_rect(bx, py + 6, 18, 9, 90);
        bm_text(bx + 3, py + 7, "FM", 1, 0);
        bx -= 3;
    }
    if (a->flags & F_PSG) {
        bx -= 24;
        bm_rect(bx, py + 6, 22, 9, 91);
        bm_text(bx + 2, py + 7, "PSG", 2, 0);
    }

    /* Description */
    bm_text(px + 8, py + 20, a->desc, 2, 0);
}

static uint8_t load_stream(const char *path, uint32_t dst, uint8_t is_rle_about);

static void draw_park_scene(void) {
    /* Silence PSG while streaming full RLE park bitmap so held notes don't drag */
    psg_silence();

    /* Load pre-rendered Theme Park scene (palette + fast 65C02 RLE bitmap) */
    load_stream(cur_theme ? "/BEVERAGE/PARKNGT.RLE" : "/BEVERAGE/PARKDAY.RLE", VRAM_BITMAP, 1);

    /* Dynamic status badge: FM:OK / PSG */
    bm_rect(THEME_X, 29, 50, 13, 1);
    bm_rect(THEME_X + 1, 30, 48, 11, fm_present ? 90 : 91);
    bm_text(THEME_X + 6, 32, fm_present ? "FM:OK" : "PSG  ", fm_present ? 1 : 2, 0);

    /* Dynamic selected card border + info plaque upper area */
    draw_card_border(sel_idx, 1);
    draw_info_plaque(sel_idx);
}

static void draw_sd_modal(void) {
    psg_silence();
    int16_t x = 76, y = 78, w = 168, h = 88;
    bm_rect(x + 3, y + 3, w, h, 1);
    bm_rect(x, y, w, h, 94);
    bm_frame(x, y, w, h, 95);
    bm_text(x + 16, y + 10, "Select SD Utility:", 5, 0);

    const char *items[3] = { "VeraSDEdit (Hex)", "VeraSDFormat (FAT32)", "Cancel" };
    for (uint8_t i = 0; i < 3; i++) {
        int16_t iy = y + 26 + i * 14;
        if (i == sd_sel) bm_rect(x + 10, iy - 2, w - 20, 11, 80);
        bm_text(x + 18, iy, items[i], (i == sd_sel) ? 1 : 2, 0);
    }

    bm_hline(x + 6, y + 68, w - 12, 50);
    bm_text(x + 6, y + 74, "Insert SD Card to continue", 14, 0);
}

/* -------------------------------------------------------------------------
 * Launch Selected App via ProDOS SET_PREFIX + $0300 Chain Trampoline
 * ------------------------------------------------------------------------- */
static uint8_t pstr_buf[64];
static void to_pstr(const char *s) {
    uint8_t len = 0;
    while (s[len] && len < 62) {
        pstr_buf[len + 1] = (uint8_t)s[len];
        len++;
    }
    pstr_buf[0] = len;
}

static void launch_app(const char *dir, const char *sys_file) {
    /* 1. Silence audio & hide sprites before handing off */
    psg_silence();
    for (uint8_t i = 0; i < 16; i++) hide_sprite(i);

    /* 2. SET_PREFIX to target app subdirectory */
    to_pstr(dir);
    mli_prefix_params[0] = 1;
    mli_prefix_params[1] = (uint8_t)((uint16_t)pstr_buf & 0xFF);
    mli_prefix_params[2] = (uint8_t)((uint16_t)pstr_buf >> 8);
    if (mli_set_prefix() != 0) return;

    /* 3. OPEN the target SYS file in that prefix */
    to_pstr(sys_file);
    mli_open_params[0] = 3;
    mli_open_params[1] = (uint8_t)((uint16_t)pstr_buf & 0xFF);
    mli_open_params[2] = (uint8_t)((uint16_t)pstr_buf >> 8);
    mli_open_params[3] = 0x00; /* ProDOS I/O buffer at $9600 (clear of $2000+$7600 and stack at $BE00) */
    mli_open_params[4] = 0x96;
    mli_open_params[5] = 0x00;
    if (mli_open() != 0) return;

    uint8_t ref = mli_open_params[5];

    /* 4. Turn off VERA video output cleanly so Apple II text screen shows */
    vreg_w(0x05, 0x00);
    vreg_w(0x09, 0x00); /* DC_VIDEO = 0 */
    vreg_w(0x06, 0x00); /* IEN = 0 */
    vreg_w(0x07, 0xFF); /* clear ISR */

    /* 5. Install return-to-BEVERAGE QUIT handler in LC2 $D100, then chain to app */
    mli_install_quit_handler();
    mli_chain_to_2000(ref);
}

/* -------------------------------------------------------------------------
 * VERA VRAM PSG Stream Player (DAY.PSG @ $13500, NIGHT.PSG @ $18000)
 *   DAY   : "The Entertainer" (Scott Joplin, 1902)
 *   NIGHT : "Over the Waves"  (Juventino Rosas, 1888)
 * Format: 0x00..0x3F reg + val, 0x40..0xFE wait (cmd-0x3F) frames, 0xFF loop.
 * ------------------------------------------------------------------------- */
static uint32_t mus_ptr   = VRAM_MUS_DAY;
static uint8_t  mus_wait  = 0;
static uint8_t  mus_ready = 0; /* bit0 = DAY loaded, bit1 = NIGHT loaded */

static uint8_t load_stream(const char *path, uint32_t dst, uint8_t is_rle_about) {
    uint8_t * const buf = (uint8_t *)0x9A00; /* 4KB chunk buffer ($9A00-$A9FF), clear of $9600 I/O & stack */
    to_pstr(path);
    mli_open_params[0] = 3;
    mli_open_params[1] = (uint8_t)((uint16_t)pstr_buf & 0xFF);
    mli_open_params[2] = (uint8_t)((uint16_t)pstr_buf >> 8);
    mli_open_params[3] = 0x00; /* ProDOS I/O buffer at $9600 */
    mli_open_params[4] = 0x96;
    mli_open_params[5] = 0x00;
    if (mli_open() != 0) return 0;

    uint8_t ref = mli_open_params[5];
    volatile uint8_t *io = vera_base();
    uint8_t ok = 0;

    if (!is_rle_about) {
        /* Raw stream (DAY.PSG / NIGHT.PSG) in 4KB chunks */
        vset_addr_fast(io, dst, 1);
        for (;;) {
            mli_read_params[0] = 4;
            mli_read_params[1] = ref;
            mli_read_params[2] = 0x00;
            mli_read_params[3] = 0x9A;
            mli_read_params[4] = 0x00; /* request 4096 bytes */
            mli_read_params[5] = 0x10;
            mli_read_params[6] = 0x00;
            mli_read_params[7] = 0x00;
            uint8_t err = mli_read();
            uint16_t got = (uint16_t)mli_read_params[6] | ((uint16_t)mli_read_params[7] << 8);
            if (got == 0 || (err != 0 && err != 0x4C)) break;
            for (uint16_t i = 0; i < got; i++) io[0x03] = buf[i];
            ok = 1;
            if (got < 4096 || err == 0x4C) break;
        }
    } else {
        /* RLE page (PARK_DAY/NGT.RLE or ABOUT1/2.RLE): 512B palette + 65C02 fast RLE */
        mli_read_params[0] = 4;
        mli_read_params[1] = ref;
        mli_read_params[2] = 0x00;
        mli_read_params[3] = 0x9A;
        mli_read_params[4] = 0x00;
        mli_read_params[5] = 0x10; /* read first 4096 bytes */
        mli_read_params[6] = 0x00;
        mli_read_params[7] = 0x00;
        uint8_t err = mli_read();
        uint16_t got = (uint16_t)mli_read_params[6] | ((uint16_t)mli_read_params[7] << 8);
        if (got >= 512 && (err == 0 || err == 0x4C)) {
            vset_addr_fast(io, VRAM_PAL, 1);
            for (uint16_t i = 0; i < 512; i++) io[0x03] = buf[i];
            vset_addr_fast(io, dst, 1);

            uint16_t rem = (uint16_t)(got - 512);
            rle_ptr_lo   = 0x00;
            rle_ptr_hi   = 0x9C; /* right after 512B palette ($9A00 + $0200) */
            rle_avail_lo = (uint8_t)(rem & 0xFF);
            rle_avail_hi = (uint8_t)(rem >> 8);
            rle_ref      = ref;
            rle_eof      = (got < 4096 || err == 0x4C) ? 1 : 0;
            rle_slot_hi  = vera_hi;
            rle_decode_to_vram();
            ok = 1;
        }
    }

    mli_close_params[0] = 1;
    mli_close_params[1] = ref;
    mli_close();
    return ok;
}

static inline uint8_t load_vram_file(const char *path, uint32_t dst) {
    return load_stream(path, dst, 0);
}

static void mus_select_theme(uint8_t theme) {
    psg_silence();
    mus_ptr = theme ? VRAM_MUS_NIGHT : VRAM_MUS_DAY;
    mus_wait = 0;
}

static void update_music(uint16_t frame) {
    (void)frame;
    if (muted) return;
    if ((mus_ready & (cur_theme ? 2 : 1)) == 0) return;
    if (mus_wait) { mus_wait--; return; }

    volatile uint8_t *io = vera_base();
    uint32_t base = cur_theme ? VRAM_MUS_NIGHT : VRAM_MUS_DAY;
    uint8_t guard = 64;
    while (guard--) {
        vset_addr_fast(io, mus_ptr++, 0);
        uint8_t cmd = io[0x03];
        if (cmd == 0xFF) { mus_ptr = base; continue; }
        if (cmd >= 0x40) { mus_wait = (uint8_t)(cmd - 0x3F); break; }
        vset_addr_fast(io, mus_ptr++, 0);
        uint8_t val = io[0x03];
        vset_addr_fast(io, VRAM_PSG + cmd, 0);
        io[0x03] = val;
    }
}

/* -------------------------------------------------------------------------
 * Wait for next VERA VSYNC frame (via SCANLINE rollover)
 * ------------------------------------------------------------------------- */
static void wait_vsync(void) {
    uint8_t prev = vreg_r(0x0A);
    (void)prev;
    while ((vreg_r(0x07) & 0x01) == 0) {
        /* busy wait for VSYNC bit in ISR */
    }
    vreg_w(0x07, 0x01); /* acknowledge VSYNC */
}

/* -------------------------------------------------------------------------
 * Hit-testing helpers
 * ------------------------------------------------------------------------- */
static int8_t hit_card(int16_t mx, int16_t my) {
    for (uint8_t i = 0; i < 10; i++) {
        int16_t x, y;
        card_xy(i, &x, &y);
        if (mx >= x && mx < x + CARD_W && my >= y && my < y + CARD_H)
            return (int8_t)i;
    }
    return -1;
}

static uint8_t hit_theme(int16_t mx, int16_t my) {
    return (mx >= THEME_X && mx < THEME_X + THEME_W && my >= THEME_Y && my < THEME_Y + THEME_H);
}

static uint8_t hit_help(int16_t mx, int16_t my) {
    return (mx >= HELP_X && mx < HELP_X + HELP_W && my >= HELP_Y && my < HELP_Y + HELP_H);
}

/* -------------------------------------------------------------------------
 * Wiki-style 2-page About viewer (ABOUT1.RLE / ABOUT2.RLE)
 * File layout: 512-byte VERA 12-bit palette + 76,800-byte 320x240 8bpp bitmap
 * ------------------------------------------------------------------------- */
/* Wikipedia Dark Mode UI override for indices 1..15 when NIGHT theme is active */
static const uint16_t wiki_dark_ui[15] = {
    0x0111, /* 1  page bg (#101418) */
    0x0122, /* 2  infobox bg (#1A1F24) */
    0x0223, /* 3  footer/rule bg (#222830) */
    0x0456, /* 4  border gray */
    0x0EEF, /* 5  crisp light body ink */
    0x09AB, /* 6  muted caption gray */
    0x06AF, /* 7  dark-mode wiki link blue */
    0x0237, /* 8  deep navy header bar */
    0x0C33, /* 9  games red */
    0x075A, /* 10 music purple */
    0x028B, /* 11 tools blue */
    0x0FD6, /* 12 gold rule */
    0x03A5, /* 13 green dot */
    0x0F91, /* 14 BEVERAGE orange */
    0x0FFF, /* 15 pure white ink on colored bars */
};

static uint8_t load_about_page(uint8_t page) {
    psg_silence();
    uint8_t ok = load_stream(page ? "/BEVERAGE/ABOUT2.RLE" : "/BEVERAGE/ABOUT1.RLE", VRAM_BITMAP, 1);
    if (ok && cur_theme) {
        /* Apply Dark Wikipedia palette to UI indices 1..15 (photo 16..255 untouched) */
        vera_set_addr(VRAM_PAL + 2, 1);
        for (uint8_t i = 0; i < 15; i++) {
            vdata0((uint8_t)(wiki_dark_ui[i] & 0xFF));
            vdata0((uint8_t)((wiki_dark_ui[i] >> 8) & 0x0F));
        }
    }
    /* Restart/resume current theme's PSG stream immediately so page flip never leaves silence */
    mus_select_theme(cur_theme);
    return ok;
}

static void run_about_viewer(uint8_t has_mouse, uint16_t *frame_ptr, uint8_t *prev_btn_ptr) {
    uint8_t page = 0;
    psg_silence();
    for (uint8_t i = 1; i < 16; i++) hide_sprite(i);
    if (!load_about_page(page)) {
        load_palette(cur_theme);
        draw_park_scene();
        return;
    }

    for (;;) {
        wait_vsync();
        (*frame_ptr)++;
        update_music(*frame_ptr);

        uint8_t clicked = 0;
        int16_t mx = 0, my = 0;
        if (has_mouse) {
            mouse_poll();
            mx = (int16_t)mouse_x;
            my = (int16_t)mouse_y;
            if (mx < 0) mx = 0;
            if (mx > 319) mx = 319;
            if (my < 0) my = 0;
            if (my > 239) my = 239;
            set_sprite(0, VRAM_SPR_CUR, mx, my, 3, 0);
            uint8_t down = (mouse_buttons & 0x80) != 0;
            if (down && !(*prev_btn_ptr)) clicked = 1;
            *prev_btn_ptr = down;
        }

        if (clicked) {
            /* Click [X] close button at top-right (294..314, 3..15) */
            if (mx >= 294 && mx <= 314 && my >= 3 && my <= 15) break;
            page ^= 1;
            load_about_page(page);
        }

        if (KBD_DATA & 0x80) {
            uint8_t k = KBD_DATA & 0x7F;
            KBD_STROBE = 0;
            if (k == 0x1B || k == 'q' || k == 'Q' || k == '?' || k == '/' || k == 'x' || k == 'X') {
                break;
            }
            if (k == 0x08 || k == 0x15 || k == 0x0D || k == ' ' || k == '1' || k == '2') {
                uint8_t next = (k == '1') ? 0 : ((k == '2') ? 1 : (uint8_t)(page ^ 1));
                if (next != page) {
                    page = next;
                    load_about_page(page);
                }
            }
        }
    }

    load_palette(cur_theme);
    draw_park_scene();
    mus_select_theme(cur_theme);
    prev_sel = sel_idx;
}

/* -------------------------------------------------------------------------
 * Apple II 40-col text screen fallback when no VERA card is detected
 * (matches Time Pilot's loader.c style)
 * ------------------------------------------------------------------------- */
static uint8_t *text_line_ptr(uint8_t row) {
    return (uint8_t *)(uint16_t)(0x0400u + ((uint16_t)(row & 7) << 7)
                                 + (uint16_t)(row & 0x18) * 5u);
}

static void text_home(void) {
    for (uint8_t r = 0; r < 24; r++) {
        uint8_t *p = text_line_ptr(r);
        for (uint8_t c = 0; c < 40; c++) p[c] = 0xA0;
    }
}

static void text_put_line(uint8_t row, uint8_t col, const char *s) {
    uint8_t *p = text_line_ptr(row) + col;
    while (*s) *p++ = (uint8_t)(*s++ | 0x80);
}

static void show_no_vera_screen(void) {
    *(volatile uint8_t *)0xC051 = 0; /* TEXT on */
    *(volatile uint8_t *)0xC054 = 0; /* PAGE 1 */
    *(volatile uint8_t *)0xC00C = 0; /* 40-column */
    *(volatile uint8_t *)0xC00E = 0; /* primary charset */
    text_home();
    text_put_line(0, 0, "BEVERAGE - BEYOND VERA GAMING EXPERIENCE");
    text_put_line(1, 0, "BY ANOMIXER https://github.com/anomixer");
    text_put_line(2, 0, "---------------------------------------");
    text_put_line(5, 0, "STATUS: NO VERA CARD DETECTED!");
    text_put_line(7, 0, "ERROR: VERA EXPANSION CARD NOT FOUND.");
    text_put_line(8, 0, "PLEASE INSTALL VERA CARD IN SLOT 2 OR 4.");
    text_put_line(22, 0, "PRESS ANY KEY TO EXIT...");
    KBD_STROBE = 0;
    while ((KBD_DATA & 0x80) == 0) {}
    KBD_STROBE = 0;
}

/* -------------------------------------------------------------------------
 * Main entry
 * ------------------------------------------------------------------------- */
int main(void) {
    /* 1. Detect VERA slot (Slot 2 first, then Slot 4) */
    if (probe_vera_slot(2)) {
        vera_slot = 2; vera_hi = 0xC2;
    } else if (probe_vera_slot(4)) {
        vera_slot = 4; vera_hi = 0xC4;
    } else {
        /* No VERA found — show Apple II text screen notice like Time Pilot */
        show_no_vera_screen();
        mli_quit();
    }

    /* 1b. Show centered title on Apple II 40-col text screen while VERA loads */
    text_home();
    text_put_line(11, 0, "anomixer's Apple II VERA collection v1.0");

    /* 2. Detect optional YM2151 FM chip at /DEVICE SELECT */
    fm_present = probe_fm_chip(vera_slot);

    /* 2b. Query ProDOS GET_TIME (CLOCK.SYSTEM / No-Slot Clock) for initial Day/Night theme */
    if (mli_get_time() == 0) {
        volatile uint8_t *t = (volatile uint8_t *)0xBF90;
        uint8_t valid = (uint8_t)(t[0] | t[1] | t[2] | t[3]);
        uint8_t hour  = t[3]; /* $BF93 = hour (0..23) */
        if (valid && hour < 24) {
            cur_theme = (hour >= 6 && hour < 18) ? 0 : 1;
        }
    }

    /* 3. Init VERA display: 320x240 8bpp bitmap on Layer 0 + sprites */
    psg_silence();
    vreg_w(0x05, 0x00); /* CTRL = 0 (DCSEL=0) */
    vreg_w(0x06, 0x00); /* IEN = 0 */
    vreg_w(0x07, 0xFF); /* clear ISR */
    vreg_w(0x0A, 0x40); /* DC_HSCALE = 64 (320px -> 640px) */
    vreg_w(0x0B, 0x40); /* DC_VSCALE = 64 (240px -> 480px) */
    vreg_w(0x0C, 0x00); /* DC_BORDER = 0 */

    /* Layer 0: 8bpp bitmap mode (cfg = 0x07 -> bitmap mode=1, color depth=3 (8bpp)) */
    vreg_w(0x0D, 0x07); /* L0_CONFIG */
    vreg_w(0x0F, 0x00); /* L0_TILEBASE = $00000, width=320 (bit0=0) */
    vreg_w(0x10, 0x00);
    vreg_w(0x11, 0x00);
    vreg_w(0x12, 0x00);
    vreg_w(0x13, 0x00);

    /* Hide all 128 sprites initially */
    for (uint8_t i = 0; i < 128; i++) hide_sprite(i);

    /* Upload palette, sprites, and PSG music streams into free VERA VRAM */
    load_palette(cur_theme);
    upload_sprite_data(VRAM_SPR_CUR, spr_cursor);
    upload_sprite_data(VRAM_SPR_PLN, spr_plane);
    upload_sprite_data(VRAM_SPR_BAL, spr_balloon);
    upload_sprite_data(VRAM_SPR_SPK, spr_sparkle);
    upload_sprite_data(VRAM_SPR_GON, spr_gondola);
    if (load_vram_file("/BEVERAGE/DAY.PSG", VRAM_MUS_DAY))     mus_ready |= 1;
    if (load_vram_file("/BEVERAGE/NIGHT.PSG", VRAM_MUS_NIGHT)) mus_ready |= 2;
    mus_select_theme(cur_theme);

    /* Draw initial theme park scene */
    draw_park_scene();

    /* Enable VGA output + Layer 0 + Sprites */
    vreg_w(0x09, 0x51); /* bit0=VGA, bit4=L0, bit6=Sprites */

    /* 4. Init Apple Mouse Card (if present) */
    uint8_t has_mouse = mouse_init();
    uint8_t prev_btn = 0;
    int16_t mx = 160, my = 120;
    int16_t last_mx = mx, last_my = my;

    uint16_t frame = 0;
    int16_t plane_x = -20;

    /* 5. Main 60 FPS loop */
    for (;;) {
        wait_vsync();
        frame++;

        /* Animated marquee lights (every 8 frames) */
        if ((frame & 7) == 0) {
            cycle_marquee(cur_theme, (uint8_t)(frame >> 3));
        }

        /* Background PSG theme park music */
        update_music(frame);

        /* Flying Time Pilot biplane across sky above cards */
        if ((frame & 1) == 0) {
            plane_x++;
            if (plane_x > 336) plane_x = -24;
        }
        set_sprite(1, VRAM_SPR_PLN, plane_x, 45 + (sin32[(frame >> 3) & 31] >> 2), 2, 0);

        /* 2 drifting hot-air balloons */
        set_sprite(2, VRAM_SPR_BAL, 4,  76 + (sin32[(frame >> 4) & 31] >> 2), 1, 0);
        set_sprite(3, VRAM_SPR_BAL, 302, 136 + (sin32[((frame >> 4) + 12) & 31] >> 2), 1, 0);

        /* 4 orbiting Ferris wheel gondolas (centered on unobstructed wheel) */
        for (uint8_t g = 0; g < 4; g++) {
            uint8_t ang = (uint8_t)(((frame >> 3) + g * 8) & 31);
            int16_t gx = (WHEEL_CX - 8) + (sin32[(ang + 8) & 31] * WHEEL_R) / 16;
            int16_t gy = (WHEEL_CY - 8) + (sin32[ang] * WHEEL_R) / 16;
            set_sprite((uint8_t)(4 + g), VRAM_SPR_GON, gx, gy, 2, 0);
        }

        /* Twinkling sparkle orbiting selected card */
        {
            int16_t cx, cy;
            card_xy(sel_idx, &cx, &cy);
            uint8_t a = (uint8_t)((frame >> 2) & 31);
            int16_t sx = cx + 20 + sin32[(a + 8) & 31];
            int16_t sy = cy - 4  + (sin32[a] >> 2);
            set_sprite(8, VRAM_SPR_SPK, sx, sy, 3, 0);
        }

        /* Poll Apple Mouse Card */
        uint8_t clicked = 0;
        if (has_mouse) {
            mouse_poll();
            mx = (int16_t)mouse_x;
            my = (int16_t)mouse_y;
            if (mx < 0) mx = 0;
            if (mx > 319) mx = 319;
            if (my < 0) my = 0;
            if (my > 239) my = 239;
            set_sprite(0, VRAM_SPR_CUR, mx, my, 3, 0);

            uint8_t down = (mouse_buttons & 0x80) != 0;
            if (down && !prev_btn) clicked = 1;
            prev_btn = down;

            if (!sd_menu_open && (mx != last_mx || my != last_my)) {
                int8_t h = hit_card(mx, my);
                if (h >= 0) sel_idx = (uint8_t)h;
            }
            last_mx = mx; last_my = my;
        }

        /* Update only card borders + labels + info plaque when selection changes */
        if (sel_idx != prev_sel && !sd_menu_open) {
            if (prev_sel < 10) draw_card_border(prev_sel, 0);
            draw_card_border(sel_idx, 1);
            draw_info_plaque(sel_idx);
            prev_sel = sel_idx;
        }

        /* Handle mouse click */
        if (clicked) {
            if (sd_menu_open) {
                int16_t sy = 104;
                if (mx >= 76 && mx < 244 && my >= sy - 2 && my < sy + 42) {
                    uint8_t choice = (uint8_t)((my - (sy - 2)) / 14);
                    if (choice == 0) launch_app("/BEVERAGE/VERASDEDIT/", "BASIC.SYSTEM");
                    else if (choice == 1) launch_app("/BEVERAGE/VERASDFMT/", "BASIC.SYSTEM");
                    else { sd_menu_open = 0; draw_park_scene(); prev_sel = sel_idx; }
                }
            } else if (hit_help(mx, my)) {
                run_about_viewer(has_mouse, &frame, &prev_btn);
            } else if (hit_theme(mx, my)) {
                cur_theme ^= 1;
                load_palette(cur_theme);
                draw_park_scene();
                mus_select_theme(cur_theme);
                prev_sel = sel_idx;
            } else {
                int8_t h = hit_card(mx, my);
                if (h >= 0) {
                    sel_idx = (uint8_t)h;
                    if (apps[sel_idx].flags & F_SDMEN) {
                        sd_menu_open = 1; sd_sel = 0;
                        draw_sd_modal();
                    } else {
                        launch_app(apps[sel_idx].dir, apps[sel_idx].sys_file);
                    }
                }
            }
        }

        /* Handle keyboard */
        if (KBD_DATA & 0x80) {
            uint8_t k = KBD_DATA & 0x7F;
            KBD_STROBE = 0;

            if (sd_menu_open) {
                if (k == 0x0B || k == 'w' || k == 'W' || k == 'i' || k == 'I') {
                    sd_sel = (uint8_t)((sd_sel + 2) % 3); draw_sd_modal();
                } else if (k == 0x0A || k == 's' || k == 'S' || k == 'k' || k == 'K') {
                    sd_sel = (uint8_t)((sd_sel + 1) % 3); draw_sd_modal();
                } else if (k == 0x0D || k == ' ') {
                    if (sd_sel == 0) launch_app("/BEVERAGE/VERASDEDIT/", "BASIC.SYSTEM");
                    else if (sd_sel == 1) launch_app("/BEVERAGE/VERASDFMT/", "BASIC.SYSTEM");
                    else { sd_menu_open = 0; draw_park_scene(); prev_sel = sel_idx; }
                } else if (k == 0x1B || k == 'q' || k == 'Q') {
                    sd_menu_open = 0; draw_park_scene(); prev_sel = sel_idx;
                }
                continue;
            }

            if (k == 0x08 || k == 'a' || k == 'A' || k == 'j' || k == 'J') {
                sel_idx = (uint8_t)((sel_idx + 9) % 10);
            } else if (k == 0x15 || k == 'd' || k == 'D' || k == 'l' || k == 'L') {
                sel_idx = (uint8_t)((sel_idx + 1) % 10);
            } else if (k == 0x0B || k == 'w' || k == 'W' || k == 'i' || k == 'I') {
                sel_idx = (sel_idx >= 5) ? (uint8_t)(sel_idx - 5) : (uint8_t)(sel_idx + 5);
            } else if (k == 0x0A || k == 's' || k == 'S' || k == 'k' || k == 'K') {
                sel_idx = (sel_idx < 5) ? (uint8_t)(sel_idx + 5) : (uint8_t)(sel_idx - 5);
            } else if (k == '?' || k == '/' || k == 'h' || k == 'H') {
                run_about_viewer(has_mouse, &frame, &prev_btn);
            } else if (k == 't' || k == 'T') {
                cur_theme ^= 1;
                load_palette(cur_theme);
                draw_park_scene();
                mus_select_theme(cur_theme);
                prev_sel = sel_idx;
            } else if (k == 'm' || k == 'M') {
                muted ^= 1;
                if (muted) psg_silence();
                else mus_select_theme(cur_theme);
            } else if (k == 0x0D || k == ' ') {
                if (apps[sel_idx].flags & F_SDMEN) {
                    sd_menu_open = 1; sd_sel = 0;
                    draw_sd_modal();
                } else {
                    launch_app(apps[sel_idx].dir, apps[sel_idx].sys_file);
                }
            } else if (k == 0x1B || k == 'q' || k == 'Q') {
                psg_silence();
                vreg_w(0x09, 0x00);
                mli_quit();
            }
        }
    }
}
