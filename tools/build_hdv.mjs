// Automated 32 MB ProDOS HDV Packager for BEVERAGE (BEyond VERA Gaming Experience)
// Uses ..\cadius.exe (or CADIUS env var) to extract all A2VERA apps and pack them into /BEVERAGE/<APP>/

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CADIUS = process.env.CADIUS || path.resolve('..', 'cadius.exe');
const ROOT = path.resolve('.');
const BUILD = path.join(ROOT, 'build');
const STAGE = path.join(BUILD, 'stage');
const OUT_HDV = path.join(ROOT, 'BEVERAGE.hdv');
const SYS_DIR = path.join(ROOT, 'assets', 'prodos-system');

const APPS = [
  { name: 'TIMEPILOT',  src: path.resolve('..', 'Time-Pilot', 'TimePilot-IIvera', 'disks', 'TimePilot-IIvera.hdv') },
  { name: 'HERO',       src: path.resolve('..', 'x16-hero-vera', 'x16-hero-vera.hdv') },
  { name: 'ALTEREGO',   src: path.resolve('..', 'alter-ego', 'vera', 'build', 'alter-ego-vera.hdv') },
  { name: 'FREEGEMAS',  src: path.resolve('..', 'freegemas', 'vera', 'freegemas.hdv') },
  { name: 'OTHELLO',    src: path.resolve('..', 'cx16-othello-vera', 'vera', 'cx16-othello.hdv') },
  { name: 'MELODIUS',   src: path.resolve('..', 'veramusic', 'melodius.hdv') },
  { name: 'JUKEBOX',    src: path.resolve('..', 'veramusic', 'jukebox.hdv') },
  { name: 'VERATEST',   src: path.resolve('..', 'veratest', 'veratest.po') },
  { name: 'A2DMIRROR',  src: path.resolve('..', 'a2d-vera', 'vera-mirror', 'images', 'A2D-vera-mirror.hdv') },
  { name: 'VERASDEDIT', src: path.resolve('..', 'verasdtool', 'verasdedit.po') },
  { name: 'VERASDFMT',  src: path.resolve('..', 'verasdtool', 'verasdformat.po') },
];

function cadiusIn(cwd, ...args) {
  return execFileSync(CADIUS, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function cadius(...args) {
  return execFileSync(CADIUS, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function cleanDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

function removeIfExists(dir, patterns) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      removeIfExists(full, patterns);
    } else if (patterns.some((re) => re.test(entry.name))) {
      fs.rmSync(full, { force: true });
    }
  }
}

function rewriteApplesoftPath(filePath, newPrefix) {
  const buf = fs.readFileSync(filePath);
  const out = [];
  let pos = 0;
  let addr = 0x0801;
  let changed = false;

  while (pos + 4 <= buf.length) {
    const next = buf.readUInt16LE(pos);
    if (next === 0) break;
    const lineNum = buf.readUInt16LE(pos + 2);
    let end = pos + 4;
    while (end < buf.length && buf[end] !== 0) end++;
    if (end >= buf.length) break;

    const lineStr = buf.subarray(pos + 4, end).toString('latin1');
    const replaced = lineStr.replace(/(?<![A-Za-z0-9._\/])\/MELODIUS(?=\/|["\s]|$)/g, newPrefix);
    if (replaced !== lineStr) changed = true;

    const body = Buffer.from(replaced, 'latin1');
    const nextAddr = addr + 4 + body.length + 1;
    const hdr = Buffer.alloc(4);
    hdr.writeUInt16LE(nextAddr, 0);
    hdr.writeUInt16LE(lineNum, 2);
    out.push(hdr, body, Buffer.from([0]));

    addr = nextAddr;
    pos = end + 1;
  }

  if (changed) {
    out.push(Buffer.from([0, 0]));
    fs.writeFileSync(filePath, Buffer.concat(out));
  }
  return changed;
}

function patchMelodiusPaths(dir) {
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      count += patchMelodiusPaths(full);
    } else if (/#FC0801$/i.test(entry.name)) {
      if (rewriteApplesoftPath(full, '/BEVERAGE/MELODIUS')) count++;
    }
  }
  return count;
}

function addDirRecursive(localDir, prodosDir) {
  let count = 0;
  for (const entry of fs.readdirSync(localDir, { withFileTypes: true })) {
    const full = path.join(localDir, entry.name);
    if (entry.isDirectory()) {
      const sub = `${prodosDir}/${entry.name}`;
      cadius('CREATEFOLDER', OUT_HDV, sub);
      count += addDirRecursive(full, sub);
    } else {
      cadius('ADDFILE', OUT_HDV, prodosDir, full);
      count++;
    }
  }
  return count;
}

console.log('1. Preparing staging directory...');
cleanDir(STAGE);

console.log('2. Creating 32 MB ProDOS volume BEVERAGE.hdv...');
if (fs.existsSync(OUT_HDV)) fs.rmSync(OUT_HDV, { force: true });
cadius('CREATEVOLUME', OUT_HDV, 'BEVERAGE', '32MB');

console.log('3. Adding root boot files (PRODOS, CLOCK.SYSTEM, BEVERAGE.SYSTEM)...');
const bevSys = path.join(STAGE, 'BEVERAGE.SYSTEM#FF2000');
fs.copyFileSync(path.join(BUILD, 'BEVERAGE.SYSTEM'), bevSys);

cadius('ADDFILE', OUT_HDV, '/BEVERAGE', path.join(SYS_DIR, 'PRODOS#FF0000'));
cadius('ADDFILE', OUT_HDV, '/BEVERAGE', path.join(SYS_DIR, 'CLOCK.SYSTEM#FF0000'));
cadius('ADDFILE', OUT_HDV, '/BEVERAGE', bevSys);

const dayPsg = path.join(STAGE, 'DAY.PSG#060000');
const nightPsg = path.join(STAGE, 'NIGHT.PSG#060000');
fs.copyFileSync(path.join(BUILD, 'DAY.PSG'), dayPsg);
fs.copyFileSync(path.join(BUILD, 'NIGHT.PSG'), nightPsg);
cadius('ADDFILE', OUT_HDV, '/BEVERAGE', dayPsg);
cadius('ADDFILE', OUT_HDV, '/BEVERAGE', nightPsg);

const about1 = path.join(STAGE, 'ABOUT1.RLE#060000');
const about2 = path.join(STAGE, 'ABOUT2.RLE#060000');
fs.copyFileSync(path.join(BUILD, 'ABOUT1.RLE'), about1);
fs.copyFileSync(path.join(BUILD, 'ABOUT2.RLE'), about2);
cadius('ADDFILE', OUT_HDV, '/BEVERAGE', about1);
cadius('ADDFILE', OUT_HDV, '/BEVERAGE', about2);

const parkDay = path.join(STAGE, 'PARKDAY.RLE#060000');
const parkNgt = path.join(STAGE, 'PARKNGT.RLE#060000');
fs.copyFileSync(path.join(BUILD, 'PARKDAY.RLE'), parkDay);
fs.copyFileSync(path.join(BUILD, 'PARKNGT.RLE'), parkNgt);
cadius('ADDFILE', OUT_HDV, '/BEVERAGE', parkDay);
cadius('ADDFILE', OUT_HDV, '/BEVERAGE', parkNgt);

console.log('4. Extracting and packing all 11 A2VERA apps...');
for (const app of APPS) {
  if (!fs.existsSync(app.src)) {
    console.warn(`   [SKIP] Missing source: ${app.src}`);
    continue;
  }
  const relExt = `_ext_${app.name}`;
  const extDir = path.join(STAGE, relExt);
  fs.rmSync(extDir, { recursive: true, force: true });
  console.log(`   -> ${app.name} (${path.basename(app.src)})`);
  // Use relative path with cwd=STAGE: Cadius 1.4.5 fails on Windows absolute output paths
  cadiusIn(STAGE, 'EXTRACTVOLUME', app.src, relExt);

  const entries = fs.readdirSync(extDir, { withFileTypes: true });
  const dirs = entries.filter((e) => e.isDirectory());
  const srcRoot = (dirs.length === 1 && entries.length === 1)
    ? path.join(extDir, dirs[0].name)
    : extDir;

  // Strip duplicate PRODOS / CLOCK.SYSTEM and Cadius metadata inside subfolder
  removeIfExists(srcRoot, [/^PRODOS#/i, /^CLOCK\.SYSTEM#/i, /^_FileInformation\.txt$/i]);

  // Patch hardcoded /MELODIUS/ paths in Applesoft BASIC menus so they resolve under /BEVERAGE/MELODIUS/
  if (app.name === 'MELODIUS') {
    const patched = patchMelodiusPaths(srcRoot);
    console.log(`      patched ${patched} BASIC files (/MELODIUS -> /BEVERAGE/MELODIUS)`);
  }

  // Create target subfolder in HDV and copy contents recursively
  cadius('CREATEFOLDER', OUT_HDV, `/BEVERAGE/${app.name}`);
  const added = addDirRecursive(srcRoot, `/BEVERAGE/${app.name}`);
  console.log(`      added ${added} files`);
}

console.log('5. Verifying volume integrity...');
const checkOut = cadius('CHECKVOLUME', OUT_HDV);
console.log(checkOut.trim());

const catOut = cadius('CATALOG', OUT_HDV);
const summaryLine = catOut.split(/\r?\n/).find((l) => l.includes('Block :'));
console.log('Summary:', summaryLine ? summaryLine.trim() : '(ok)');
console.log(`Done! Output: ${OUT_HDV}`);
