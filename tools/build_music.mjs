// Generates rich multi-channel VERA PSG event streams for BEVERAGE:
//   build/DAY.PSG   - "The Entertainer" (Scott Joplin, 1902 - Public Domain)
//   build/NIGHT.PSG - "Over the Waves"  (Juventino Rosas, 1888 - Public Domain)
//
// Stream format (stored in free VERA VRAM at $13500 and $18000):
//   0x00..0x3F : PSG register offset (0..63), followed by 1 data byte
//   0x40..0xFE : wait (cmd - 0x3F) frames at 60 Hz (1..191 frames)
//   0xFF       : loop back to stream start

import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = path.resolve('build');
fs.mkdirSync(OUT_DIR, { recursive: true });

// VERA PSG frequency = round(Hz * 131072 / 48828.125)
const NOTE_NAMES = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5,
  'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11,
};

function noteFreq(name) {
  if (!name || name === '-' || name === '.') return 0;
  const m = /^([A-G][#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`Bad note: ${name}`);
  const midi = (parseInt(m[2], 10) + 1) * 12 + NOTE_NAMES[m[1]];
  const hz = 440 * Math.pow(2, (midi - 69) / 12);
  return Math.round(hz * 131072 / 48828.125);
}

class PsgStream {
  constructor() {
    this.bytes = [];
    this.lastReg = new Int16Array(64).fill(-1);
  }
  writeReg(reg, val) {
    val &= 0xFF;
    if (this.lastReg[reg] === val) return;
    this.lastReg[reg] = val;
    this.bytes.push(reg & 0x3F, val);
  }
  setCh(ch, freq, vol, wave, pan = 0xC0) {
    const base = ch * 4;
    this.writeReg(base + 0, freq & 0xFF);
    this.writeReg(base + 1, (freq >> 8) & 0xFF);
    this.writeReg(base + 2, pan | (vol & 0x3F)); // L=0x40, R=0x80, L+R=0xC0
    this.writeReg(base + 3, wave & 0xFF);
  }
  setVol(ch, vol, pan = 0xC0) {
    this.writeReg(ch * 4 + 2, pan | (Math.max(0, Math.min(63, vol)) & 0x3F));
  }
  wait(frames) {
    let f = Math.round(frames);
    while (f > 0) {
      const chunk = Math.min(f, 191);
      this.bytes.push(0x3F + chunk);
      f -= chunk;
    }
  }
  endLoop() {
    this.bytes.push(0xFF);
  }
  toBuffer() {
    return Buffer.from(this.bytes);
  }
}

// Render a timeline of note events into a compact 60 Hz PSG stream.
// Each event: { t: startFrame, dur: frames, ch, freq, vol, wave, env }
// env: 'calliope' | 'bell' | 'pad' | 'bass' | 'kick' | 'snare' | 'shaker'
function renderTimeline(events, totalFrames) {
  const s = new PsgStream();
  // Group active notes by frame, stepping every 2 frames for silky envelopes & compact files
  const active = new Array(8).fill(null);
  const byStart = new Map();
  for (const ev of events) {
    const k = Math.round(ev.t / 2) * 2;
    if (!byStart.has(k)) byStart.set(k, []);
    byStart.get(k).push(ev);
  }

  let pendingWait = 0;
  const flushWait = () => {
    if (pendingWait > 0) { s.wait(pendingWait); pendingWait = 0; }
  };

  for (let f = 0; f < totalFrames; f += 2) {
    const starts = byStart.get(f);
    let dirty = false;

    if (starts) {
      for (const ev of starts) {
        active[ev.ch] = {
          ch: ev.ch,
          freq: ev.freq,
          vol: ev.vol,
          wave: ev.wave,
          env: ev.env,
          pan: ev.pan ?? 0xC0,
          start: f,
          dur: Math.max(2, Math.round(ev.dur)),
        };
        flushWait();
        s.setCh(ev.ch, ev.freq, ev.vol, ev.wave, ev.pan ?? 0xC0);
        dirty = true;
      }
    }

    // Update envelopes every 2 frames
    for (let ch = 0; ch < 8; ch++) {
      const a = active[ch];
      if (!a) continue;
      const age = f - a.start;
      if (age === 0 && dirty) continue;
      if (age >= a.dur) {
        flushWait();
        s.setVol(ch, 0, a.pan);
        active[ch] = null;
        continue;
      }
      const p = age / a.dur;
      let v = a.vol;
      let freq = a.freq;

      if (a.env === 'calliope') {
        v = Math.round(a.vol * (p < 0.7 ? (1 - p * 0.25) : Math.max(0.15, (1 - p) / 0.3 * 0.82)));
      } else if (a.env === 'bell') {
        v = Math.round(a.vol * Math.pow(1 - p, 1.55));
      } else if (a.env === 'pad') {
        const atk = Math.min(1, age / 8);
        const rel = p > 0.75 ? (1 - p) / 0.25 : 1;
        v = Math.round(a.vol * atk * rel);
      } else if (a.env === 'bass') {
        v = Math.round(a.vol * Math.max(0.2, 1 - p * 0.75));
      } else if (a.env === 'kick') {
        v = Math.round(a.vol * Math.max(0, 1 - age / 8));
        freq = Math.max(120, Math.round(a.freq * (1 - age * 0.08)));
        flushWait();
        s.setCh(ch, freq, v, a.wave, a.pan);
        continue;
      } else if (a.env === 'snare' || a.env === 'shaker') {
        v = Math.round(a.vol * Math.max(0, 1 - age / (a.env === 'snare' ? 6 : 4)));
      }
      flushWait();
      s.setVol(ch, v, a.pan);
    }

    pendingWait += 2;
  }

  flushWait();
  // Silence all 8 channels before loop
  for (let ch = 0; ch < 8; ch++) s.setVol(ch, 0);
  s.endLoop();
  return s.toBuffer();
}

function pushNote(ev, t, dur, ch, note, vol, wave, env, pan = 0xC0) {
  const f = noteFreq(note);
  if (!f) return;
  ev.push({ t, dur, ch, freq: f, vol, wave, env, pan });
}

// ===========================================================================
// DAY.PSG — "The Entertainer" (Scott Joplin, 1902 — C major, 2/4 time)
// Every measure is EXACTLY 8 sixteenth-notes (asserted!) so melody & stride
// bass stay 100% locked together. '~' ties/extends the previous melody note.
// ===========================================================================
function buildEntertainer() {
  const S = 10; // 1 sixteenth = 10 frames (slightly faster than 11, crisp ragtime)
  const BAR = 8 * S;
  const ev = [];
  let barIdx = 0;

  // Verify each measure totals exactly 8 sixteenths and emit melody notes
  const melBar = (notes) => {
    const startT = barIdx * BAR;
    let units = 0;
    let lastEv = null;
    for (const [n, len] of notes) {
      if (n === '~') {
        if (lastEv) lastEv.dur += len * S;
      } else if (n !== '-') {
        const t = startT + units * S;
        pushNote(ev, t, len * S - 1, 0, n, 44, 0x1F, 'calliope');
        lastEv = ev[ev.length - 1];
      } else {
        lastEv = null;
      }
      units += len;
    }
    if (units !== 8) {
      throw new Error(`Entertainer bar ${barIdx} length=${units}, expected 8`);
    }
    barIdx++;
    return startT;
  };

  // Classic 2/4 ragtime stride bar with stereo-panned chords (ch1 L, ch2 R),
  // bouncy bass (ch3), snare/shaker (ch4), and soft kick (ch5)
  const stride = (startT, bass1, chord1, bass2, chord2, fill = false) => {
    pushNote(ev, startT + 0 * S, 2 * S - 1, 3, bass1, 40, 0x80, 'bass', 0xC0);
    pushNote(ev, startT + 0 * S, 5, 5, 'C3', 28, 0x80, 'kick', 0xC0);

    for (let i = 0; i < chord1.length; i++) {
      pushNote(ev, startT + 2 * S, 2 * S - 1, i === 0 ? 1 : 2, chord1[i],
               i === 0 ? 22 : 19, i === 0 ? 0x3F : 0x40, 'calliope', i === 0 ? 0x40 : 0x80);
    }
    pushNote(ev, startT + 2 * S, 4, 4, 'E5', 12, 0xC0, 'shaker', 0x80);

    pushNote(ev, startT + 4 * S, 2 * S - 1, 3, bass2, 36, 0x80, 'bass', 0xC0);
    pushNote(ev, startT + 4 * S, 5, 5, 'C3', 22, 0x80, 'kick', 0xC0);

    for (let i = 0; i < chord2.length; i++) {
      pushNote(ev, startT + 6 * S, 2 * S - 1, i === 0 ? 1 : 2, chord2[i],
               i === 0 ? 22 : 19, i === 0 ? 0x3F : 0x40, 'calliope', i === 0 ? 0x40 : 0x80);
    }
    pushNote(ev, startT + 6 * S, 5, 4, 'C5', fill ? 18 : 14, 0xC0, 'snare', 0x40);
    if (fill) {
      pushNote(ev, startT + 7 * S, 4, 4, 'F5', 13, 0xC0, 'shaker', 0x80);
    }
  };

  // Optional sparkling octave-up calliope voice (ch6) for Theme B / climax!
  const octUp = (note) => note.replace(/(\d)$/, (_, d) => String(Math.min(6, parseInt(d, 10) + 1)));
  let sparkle = false;
  const melBarSpark = (notes) => {
    const startT = barIdx * BAR;
    let units = 0;
    let lastEv = null;
    for (const [n, len] of notes) {
      if (n !== '-') {
        const t = startT + units * S;
        pushNote(ev, t, len * S - 1, 0, n, 44, 0x1F, 'calliope', 0xC0);
        lastEv = ev[ev.length - 1];
        if (sparkle) {
          pushNote(ev, t, len * S - 1, 6, octUp(n), 14, 0x0C, 'bell', 0x80);
        }
      } else {
        lastEv = null;
      }
      units += len;
    }
    if (units !== 8) {
      throw new Error(`Entertainer bar ${barIdx} length=${units}, expected 8`);
    }
    barIdx++;
    return startT;
  };

  // Intro (4 bars, exact descending ragtime octaves + G4 punch before pickup!)
  melBar([['D6',1],['E6',1],['C6',1],['A5',2],['B5',1],['G5',2]]);
  melBar([['D5',1],['E5',1],['C5',1],['A4',2],['B4',1],['G4',2]]);
  melBar([['D4',1],['E4',1],['C4',1],['A3',2],['B3',1],['A3',1],['Ab3',1]]);
  const b3 = melBar([['G3',3],['-',1],['G4',2],['D4',1],['D#4',1]]);
  pushNote(ev, b3, 4 * S, 3, 'G3', 38, 0x80, 'bass');
  pushNote(ev, b3, 4 * S, 1, 'B3', 22, 0x3F, 'pad');
  pushNote(ev, b3, 4 * S, 2, 'D4', 20, 0x40, 'pad');

  // Theme A (16 bars, exact Joplin phrasing & stride lock!)
  // Phrase 1 (use tied C5 across bar 4->5 so it does not double-trigger!)
  const b4  = melBar([['E4',1],['C5',2],['E4',1],['C5',2],['E4',1],['C5',1]]);
  stride(b4, 'C3',['E4','G4'], 'G3',['E4','G4']);
  const b5  = melBar([['-',5],['C5',1],['D5',1],['D#5',1]]);
  ev.filter(e => e.ch === 0 && e.t === b4 + 7 * S).forEach(e => { e.dur += 4 * S; });
  stride(b5, 'C3',['E4','G4'], 'C3',['E4','G4']);
  const b6  = melBar([['E5',1],['C5',1],['D5',1],['E5',2],['B4',1],['D5',2]]);
  stride(b6, 'F3',['F4','A4'], 'G3',['F4','B4']);
  const b7  = melBar([['C5',5],['-',1],['D4',1],['D#4',1]]);
  stride(b7, 'C3',['E4','G4'], 'G3',['E4','G4']);

  // Phrase 2
  const b8  = melBar([['E4',1],['C5',2],['E4',1],['C5',2],['E4',1],['C5',1]]);
  stride(b8, 'C3',['E4','G4'], 'G3',['E4','G4']);
  const b9  = melBar([['-',5],['A4',1],['G4',1],['F#4',1]]);
  ev.filter(e => e.ch === 0 && e.t === b8 + 7 * S).forEach(e => { e.dur += 4 * S; });
  stride(b9, 'C3',['E4','G4'], 'A3',['C4','E4']);
  const b10 = melBar([['A4',1],['C5',1],['E5',2],['D5',1],['C5',1],['A4',2]]);
  stride(b10,'D3',['F#4','A4'], 'D3',['F#4','A4']);
  const b11 = melBar([['D5',5],['-',1],['D4',1],['D#4',1]]);
  stride(b11,'G3',['F4','B4'], 'G3',['F4','B4']);

  // Phrase 3
  const b12 = melBar([['E4',1],['C5',2],['E4',1],['C5',2],['E4',1],['C5',1]]);
  stride(b12,'C3',['E4','G4'], 'G3',['E4','G4']);
  const b13 = melBar([['-',5],['C5',1],['D5',1],['D#5',1]]);
  ev.filter(e => e.ch === 0 && e.t === b12 + 7 * S).forEach(e => { e.dur += 4 * S; });
  stride(b13,'C3',['E4','G4'], 'C3',['E4','G4']);
  const b14 = melBar([['E5',1],['C5',1],['D5',1],['E5',2],['B4',1],['D5',2]]);
  stride(b14,'F3',['F4','A4'], 'G3',['F4','B4']);
  const b15 = melBar([['C5',5],['-',1],['C5',1],['D5',1]]);
  stride(b15,'C3',['E4','G4'], 'C3',['E4','G4']);

  // Phrase 4 (classic ragtime turnaround cadence)
  const b16 = melBar([['E5',1],['C5',1],['D5',1],['E5',2],['C5',1],['D5',1],['C5',1]]);
  stride(b16,'F3',['F4','A4'], 'C3',['E4','G4']);
  const b17 = melBar([['E5',1],['C5',1],['D5',1],['E5',2],['C5',1],['D5',1],['C5',1]]);
  stride(b17,'D3',['F4','A4'], 'G3',['F4','B4']);
  const b18 = melBar([['E5',1],['C5',1],['D5',1],['E5',2],['B4',1],['D5',2]]);
  stride(b18,'C3',['E4','G4'], 'G3',['F4','B4']);
  const b19 = melBar([['C5',6],['-',1],['G4',1]]);
  stride(b19,'C3',['E4','G4'], 'G3',['F4','B4'], true);

  // Theme B (16 bars — bright soaring carnival bridge with stereo calliope sparkle!)
  sparkle = true;
  const b20 = melBarSpark([['C5',1],['E5',1],['G5',2],['E5',1],['C5',1],['G4',2]]);
  stride(b20,'C3',['E4','G4'], 'G3',['E4','G4']);
  const b21 = melBarSpark([['A4',1],['C5',1],['F5',2],['A5',2],['G5',2]]);
  stride(b21,'F3',['F4','A4'], 'C3',['F4','A4']);
  const b22 = melBarSpark([['G5',1],['E5',1],['C5',2],['E5',1],['G5',1],['C6',2]]);
  stride(b22,'C3',['E4','G4'], 'G3',['E4','G4']);
  const b23 = melBarSpark([['B5',2],['A5',1],['G5',1],['F5',2],['D5',2]]);
  stride(b23,'G3',['F4','B4'], 'G3',['F4','B4'], true);

  const b24 = melBarSpark([['C5',1],['E5',1],['G5',2],['C6',2],['A5',2]]);
  stride(b24,'C3',['E4','G4'], 'A3',['C4','E4']);
  const b25 = melBarSpark([['F5',1],['G5',1],['A5',2],['C6',2],['A5',2]]);
  stride(b25,'F3',['F4','A4'], 'F3',['F4','A4']);
  const b26 = melBarSpark([['G5',2],['E5',1],['C5',1],['D5',2],['F5',2]]);
  stride(b26,'C3',['E4','G4'], 'G3',['F4','B4']);
  const b27 = melBarSpark([['E5',4],['-',2],['D4',1],['D#4',1]]);
  stride(b27,'C3',['E4','G4'], 'G3',['F4','B4'], true);

  // Grand Reprise A' (8-bar sparkling finale with octave shimmer + fuller fills!)
  const b28 = melBarSpark([['E4',1],['C5',2],['E4',1],['C5',2],['E4',1],['C5',1]]);
  stride(b28,'C3',['E4','G4'], 'G3',['E4','G4']);
  const b29 = melBarSpark([['-',5],['C5',1],['D5',1],['D#5',1]]);
  ev.filter(e => e.ch === 0 && e.t === b28 + 7 * S).forEach(e => { e.dur += 4 * S; });
  stride(b29,'C3',['E4','G4'], 'C3',['E4','G4'], true);
  const b30 = melBarSpark([['E5',1],['C5',1],['D5',1],['E5',2],['B4',1],['D5',2]]);
  stride(b30,'F3',['F4','A4'], 'G3',['F4','B4']);
  const b31 = melBarSpark([['C5',5],['-',1],['C5',1],['D5',1]]);
  stride(b31,'C3',['E4','G4'], 'C3',['E4','G4']);
  const b32 = melBarSpark([['E5',1],['C5',1],['D5',1],['E5',2],['C5',1],['D5',1],['C5',1]]);
  stride(b32,'F3',['F4','A4'], 'C3',['E4','G4'], true);
  const b33 = melBarSpark([['E5',1],['C5',1],['D5',1],['E5',2],['C5',1],['D5',1],['C5',1]]);
  stride(b33,'D3',['F4','A4'], 'G3',['F4','B4'], true);
  const b34 = melBarSpark([['E5',1],['C5',1],['D5',1],['E5',2],['B4',1],['D5',2]]);
  stride(b34,'C3',['E4','G4'], 'G3',['F4','B4'], true);
  const b35 = melBarSpark([['C5',6],['-',2]]);
  stride(b35,'C3',['E4','G4'], 'G3',['E4','G4'], true);

  return renderTimeline(ev, barIdx * BAR);
}

// ===========================================================================
// NIGHT.PSG — "Over the Waves" (Sobre las Olas, Juventino Rosas, 1888)
// Classic 3/4 Ferris wheel / carousel waltz!
// Tempo: 16 frames per beat (~112 BPM waltz — dreamy & relaxing!)
// ===========================================================================
function buildOverTheWaves() {
  const B = 16; // 1 beat = 16 frames (1 measure = 48 frames = 0.8s? Wait: 16/60=0.267s, 3*0.267=0.8s -> 225? Actually 18 frames = 0.3s/beat, 1 measure = 0.9s -> ~66 bars/min, super dreamy!)
  const BEAT = 18;
  const ev = [];
  let bar = 0;

  const waltzBar = (bass, chord, melBeats) => {
    const bt = bar * 3 * BEAT;
    // Beat 1: warm stereo waltz bass + deep cello fifth
    pushNote(ev, bt, 2.6 * BEAT, 3, bass, 38, 0x80, 'bass', 0xC0);
    // Beats 2 & 3: wide stereo flowing "pah - pah" chord (ch1 Left, ch2 Right)
    for (let i = 0; i < chord.length; i++) {
      const pan = (i === 0) ? 0x40 : 0x80;
      pushNote(ev, bt + BEAT, BEAT - 2, i === 0 ? 1 : 2, chord[i], 19, i === 0 ? 0x3F : 0x80, 'bell', pan);
      pushNote(ev, bt + 2 * BEAT, BEAT - 2, i === 0 ? 1 : 2, chord[i], 17, i === 0 ? 0x3F : 0x80, 'bell', pan);
    }
    // Sustained warm string pad on beat 1 (ch5)
    pushNote(ev, bt, 2.8 * BEAT, 5, chord[0], 11, 0x80, 'pad', 0xC0);
    // Melody events: array of [offsetBeats, durBeats, note]
    for (const [off, dur, note] of melBeats) {
      if (note !== '-') {
        pushNote(ev, bt + off * BEAT, dur * BEAT - 2, 0, note, 42, 0x3F, 'bell', 0xC0);
        // Delicate shimmer chime sparkle on sustained beat-1 notes (ch4 Right)
        if (dur >= 2 && off === 0) {
          pushNote(ev, bt, dur * BEAT, 4, note, 13, 0x08, 'bell', 0x80);
        }
      }
    }
    bar++;
  };

  // Gentle 4-bar music-box intro (G major / E minor sparkle)
  waltzBar('G3', ['B3','D4'], [[0,1,'B4'],[1,1,'D5'],[2,1,'G5']]);
  waltzBar('G3', ['B3','D4'], [[0,2,'F#5'],[2,1,'E5']]);
  waltzBar('D3', ['A3','C4'], [[0,3,'D5']]);
  waltzBar('D3', ['A3','C4'], [[0,2,'D5'],[2,1,'B4']]);

  // Iconic Main Waltz Theme A (16 bars, soaring Over the Waves!)
  waltzBar('G3', ['B3','D4'], [[0,3,'D5']]);
  waltzBar('G3', ['B3','D4'], [[0,2,'B4'],[2,1,'D5']]);
  waltzBar('G3', ['B3','D4'], [[0,3,'G5']]);
  waltzBar('G3', ['B3','D4'], [[0,2,'D5'],[2,1,'E5']]);
  waltzBar('D3', ['A3','C4'], [[0,3,'F#5']]);
  waltzBar('D3', ['A3','C4'], [[0,2,'D5'],[2,1,'E5']]);
  waltzBar('D3', ['A3','C4'], [[0,3,'C5']]);
  waltzBar('D3', ['A3','C4'], [[0,2,'A4'],[2,1,'B4']]);

  waltzBar('D3', ['A3','C4'], [[0,3,'C5']]);
  waltzBar('D3', ['A3','C4'], [[0,2,'A4'],[2,1,'C5']]);
  waltzBar('D3', ['A3','C4'], [[0,3,'F#5']]);
  waltzBar('D3', ['A3','C4'], [[0,2,'E5'],[2,1,'D5']]);
  waltzBar('G3', ['B3','D4'], [[0,3,'D5']]);
  waltzBar('G3', ['B3','D4'], [[0,2,'B4'],[2,1,'G4']]);
  waltzBar('G3', ['B3','D4'], [[0,3,'B4']]);
  waltzBar('D3', ['A3','C4'], [[0,2,'A4'],[2,1,'-']]);

  // Section B — luminous rising Ferris wheel bridge (16 bars)
  waltzBar('G3', ['B3','D4'], [[0,1,'B4'],[1,1,'C5'],[2,1,'D5']]);
  waltzBar('E3', ['G3','B3'], [[0,2,'E5'],[2,1,'G5']]);
  waltzBar('C3', ['E4','G4'], [[0,3,'E5']]);
  waltzBar('C3', ['E4','G4'], [[0,2,'C5'],[2,1,'E5']]);
  waltzBar('G3', ['B3','D4'], [[0,3,'D5']]);
  waltzBar('G3', ['B3','D4'], [[0,2,'B4'],[2,1,'G4']]);
  waltzBar('D3', ['A3','C4'], [[0,3,'A4']]);
  waltzBar('D3', ['A3','C4'], [[0,2,'D5'],[2,1,'-']]);

  waltzBar('G3', ['B3','D4'], [[0,1,'G4'],[1,1,'A4'],[2,1,'B4']]);
  waltzBar('C3', ['E4','G4'], [[0,2,'C5'],[2,1,'E5']]);
  waltzBar('A3', ['C4','E4'], [[0,3,'A5']]);
  waltzBar('D3', ['A3','C4'], [[0,2,'F#5'],[2,1,'D5']]);
  waltzBar('G3', ['B3','D4'], [[0,2,'G5'],[2,1,'D5']]);
  waltzBar('E3', ['G3','B3'], [[0,2,'B4'],[2,1,'G4']]);
  waltzBar('D3', ['A3','C4'], [[0,2,'A4'],[2,1,'F#4']]);
  waltzBar('G3', ['B3','D4'], [[0,3,'G4']]);

  // Section C — luminous floating Ferris wheel finale (16 bars)
  waltzBar('G3', ['B3','D4'], [[0,2,'B4'],[2,1,'D5']]);
  waltzBar('G3', ['B3','D4'], [[0,2,'G5'],[2,1,'B5']]);
  waltzBar('C3', ['E4','G4'], [[0,3,'A5']]);
  waltzBar('C3', ['E4','G4'], [[0,2,'G5'],[2,1,'E5']]);
  waltzBar('D3', ['A3','C4'], [[0,2,'F#5'],[2,1,'D5']]);
  waltzBar('D3', ['A3','C4'], [[0,2,'E5'],[2,1,'C5']]);
  waltzBar('G3', ['B3','D4'], [[0,3,'D5']]);
  waltzBar('G3', ['B3','D4'], [[0,2,'B4'],[2,1,'G4']]);

  waltzBar('E3', ['G3','B3'], [[0,2,'G5'],[2,1,'E5']]);
  waltzBar('C3', ['E4','G4'], [[0,2,'E5'],[2,1,'C5']]);
  waltzBar('A3', ['C4','E4'], [[0,3,'E5']]);
  waltzBar('D3', ['A3','C4'], [[0,2,'D5'],[2,1,'C5']]);
  waltzBar('G3', ['B3','D4'], [[0,2,'B4'],[2,1,'D5']]);
  waltzBar('D3', ['A3','C4'], [[0,2,'A4'],[2,1,'F#4']]);
  waltzBar('G3', ['B3','D4'], [[0,3,'G4']]);
  waltzBar('G3', ['B3','D4'], [[0,3,'G5']]);

  return renderTimeline(ev, bar * 3 * BEAT);
}

const dayBuf = buildEntertainer();
const nightBuf = buildOverTheWaves();
fs.writeFileSync(path.join(OUT_DIR, 'DAY.PSG'), dayBuf);
fs.writeFileSync(path.join(OUT_DIR, 'NIGHT.PSG'), nightBuf);
console.log(`Generated DAY.PSG (${dayBuf.length} bytes) & NIGHT.PSG (${nightBuf.length} bytes)`);
