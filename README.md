# BEVERAGE — BEyond VERA Gaming Experience

An all-in-one **32 MB bootable ProDOS HDV** (`BEVERAGE.hdv`) bundling all of **anomixer's Apple II + VERA** games, music players, demos, and utilities behind an animated **Theme Park graphical launcher** (`BEVERAGE.SYSTEM`).

**[Landing Page →](https://anomixer.github.io/beverage/)** · **[Play in Apple2TS →](https://apple2ts.com/?theme=dark&slot2=vera&tab=vera#https://github.com/anomixer/beverage/releases/latest/download/BEVERAGE.hdv.zip)** · **[Download v1.0 →](https://github.com/anomixer/beverage/releases/latest)**

| DAY — Sunny Park (*The Entertainer*) | NIGHT — Neon Arcade (*Over the Waves*) |
| :---: | :---: |
| ![BEVERAGE Day Theme](docs/screenshot_day.png) | ![BEVERAGE Night Theme](docs/screenshot_night.png) |

## Features

- **Dual Switchable Themes (`T` key or click `DAY` / `NIGHT`, auto-selected by clock)**:
  - Automatically loads `CLOCK.SYSTEM` (No-Slot Clock / Thunderclock / IIgs) on boot and queries ProDOS `GET_TIME`: **6:00 AM–5:59 PM → DAY**, **6:00 PM–5:59 AM → NIGHT** (defaults to `DAY` if no clock is present).
  - **DAY (Sunny Park)**: Sky-blue gradient, fluffy clouds, rolling green hills, golden marquee, 7-channel stereo VERA VRAM-streamed ***The Entertainer*** (Scott Joplin, 1902 — Intro+A+B+A' ragtime calliope, octave shimmer, stereo chords, stride bass, kick & snare fills).
  - **NIGHT (Neon Arcade)**: Indigo/magenta starry sky, dark neon skyline, glowing cyan/magenta marquee, 6-channel stereo VERA VRAM-streamed ***Over the Waves*** (Juventino Rosas, 1888 — Intro+A+B+C 3/4 Ferris wheel music-box waltz with warm string pad & chimes).
- **Animated VERA 320×240 8bpp Plaza**:
  - `anomixer's Apple II VERA collection v1.0` header above the palette-cycled **BEVERAGE Theme Park** banner, with black-outlined `BEyond VERA Gaming Experience` subtitle (orange `BE`, `VERA`, `G`, `E` acronym letters) for crisp contrast in both themes.
  - Full-name attraction cards with mixed-case 5×7 font (`ASCII 32..122`).
  - Hardware sprites: flying Time Pilot biplane, floating hot-air balloons, unobstructed upper-right Ferris wheel with rotating gondolas, twinkling selection sparkle, and mouse cursor.
  - Pauses PSG cleanly during full-screen redraws so held notes never drag.
  - Uses pre-rendered RLE park scenes (`PARKDAY.RLE` / `PARKNGT.RLE`), a hand-written **65C02 assembly RLE decoder** (`src/rle.s`), **VERA FX 4-byte Cache Write** fills, and partial plaque/border updates for near-instant startup, theme switches, and navigation.
- **Built-in Wiki-Style About Viewer (`?` button / `?` or `H` key)**:
  - **Page 1 (`ABOUT1.RLE`)**: Encyclopedia overview of **A2VERA** (specs, slots, emulators) with a 240-color dithered **real hardware photo** of the A2VERA EV1 + VERA X6.1 boards.
  - **Page 2 (`ABOUT2.RLE`)**: Full overview of **anomixer's BEVERAGE v1.0**, launcher features, and all 11 bundled titles.
  - Streams via a 4 KB buffer with RLE compression for fast page flips, and automatically switches between **Light Wikipedia (`DAY`)** and **Dark Wikipedia (`NIGHT`)** themes.
- **Dual Controls**:
  - **Keyboard**: Arrow keys / `WASD` / `IJKL`, `Enter`/`Space` to launch, `T` to switch theme, `M` to mute PSG, `?`/`H` for About, `Q`/`Esc` to quit.
  - **Mouse**: Apple Mouse Card in Slot 4/5 (auto-skips VERA's slot) — hover cards, click to launch, click `DAY`/`NIGHT` badge to switch theme.
- **Hardware Auto-Detection**:
  - Shows `anomixer's Apple II VERA collection v1.0` centered on the Apple II 40-column text screen on boot while VERA loads.
  - Runtime VERA slot probing (Slot 2 / Slot 4). If no VERA card is detected, displays a Time Pilot-style 40-column Apple II text screen notice and exits cleanly on keypress.
  - Runtime YM2151 / OPM2151 FM chip detection at `/DEVICE SELECT` (`$C0A0`/`$C0A1` or `$C0C0`/`$C0C1`), shown as `FM:OK` or `PSG`.
- **Clean ProDOS `$0300` Chain-Loader**:
  - Switches `SET_PREFIX` to `/BEVERAGE/<APP>/`, silences VERA audio, hides sprites, turns off VERA video, installs a return-to-BEVERAGE ProDOS `QUIT` selector in LC Bank 2 (`$D100`), and copies a self-contained `$0300` trampoline to load and jump to each app's `.SYSTEM` file at `$2000`.
  - Exiting a launched app via ProDOS `QUIT` (or `BYE` in `BASIC.SYSTEM`) returns directly to the **BEVERAGE** launcher instead of Bitsy Bye.
  - Automatically patches `MELODIUS`'s 18 Applesoft BASIC files at build time from `/MELODIUS/...` to `/BEVERAGE/MELODIUS/...` so all 94 tracks load cleanly from the subfolder.

## Bundled Software (11 Titles in 1 Volume)

| Category | Directory | Title | GitHub Repo |
| :--- | :--- | :--- | :--- |
| Arcade | `/BEVERAGE/TIMEPILOT/` | Time Pilot (1982) | [anomixer/Time-Pilot](https://github.com/anomixer/Time-Pilot) |
| Arcade | `/BEVERAGE/HERO/` | Mine Rescue (H.E.R.O.) | [anomixer/x16-hero-vera](https://github.com/anomixer/x16-hero-vera) |
| Arcade | `/BEVERAGE/ALTEREGO/` | Alter Ego | [anomixer/alter-ego](https://github.com/anomixer/alter-ego) |
| Puzzle | `/BEVERAGE/FREEGEMAS/` | Freegemas | [anomixer/freegemas](https://github.com/anomixer/freegemas) |
| Board | `/BEVERAGE/OTHELLO/` | cx16-othello | [anomixer/cx16-othello-vera](https://github.com/anomixer/cx16-othello-vera) |
| Music | `/BEVERAGE/MELODIUS/` | Melodius ZSM Jukebox (94 tracks) | [anomixer/veramusic](https://github.com/anomixer/veramusic) |
| Music | `/BEVERAGE/JUKEBOX/` | VERA Music Jukebox (6 PSG/PCM tracks) | [anomixer/veramusic](https://github.com/anomixer/veramusic) |
| Demo | `/BEVERAGE/VERATEST/` | veratest 7-in-1 Demo Suite | [anomixer/veratest](https://github.com/anomixer/veratest) |
| Demo | `/BEVERAGE/A2DMIRROR/` | Apple II DeskTop VERA Mirror (Demo) | [anomixer/a2d-vera](https://github.com/anomixer/a2d-vera) |
| Utility | `/BEVERAGE/VERASDEDIT/` | VeraSDEdit (Hex Sector Editor) | [anomixer/verasdtool](https://github.com/anomixer/verasdtool) |
| Utility | `/BEVERAGE/VERASDFMT/` | VeraSDFormat (FAT32 Formatter) | [anomixer/verasdtool](https://github.com/anomixer/verasdtool) |

## Building

Requires `llvm-mos-sdk` (`..\llvm-mos-sdk\install\bin\mos-apple2e-clang.bat`), Node.js, Python 3 + Pillow (`build_about.py`), and `..\cadius.exe`. If any sibling app repositories under `..\` are missing, `build.bat` will prompt before running `git clone`.

```powershell
.\build.bat
```

Output: `.\BEVERAGE.hdv` (32 MB ProDOS bootable hard-disk image).

## Running

- **AppleWin (VERA fork)**:
  ```powershell
  ..\AppleWin\Release\AppleWin.exe -s2 vera -s7 hdc -h1 .\BEVERAGE.hdv -power-on
  ```
- **Apple2TS**: Mount `BEVERAGE.hdv` with VERA enabled in Slot 2 or Slot 4.
