// Original adaptive soundtrack, synthesised live with WebAudio: no audio files, nothing to license.
// `eventsAt` is pure (and unit tested); the rest turns those events into sound.

const STEPS = 16; // sixteenth notes per bar

type Track = { inst: string; min: number; every?: number; drum?: string; notes?: number[][] };
export type Song = { bpm: number; mode: keyof typeof MODES; root: number; chords: number[]; tracks: Track[] };
export type Note = { inst: string; midi?: number; length?: number };

const MODES = {
  dorian: [0, 2, 3, 5, 7, 9, 10],
  minor: [0, 2, 3, 5, 7, 8, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
};

// degree 0 is the root, 7 the octave above it
export const pitch = (song: Song, degree: number) => {
  const scale = MODES[song.mode];
  return song.root + scale[((degree % 7) + 7) % 7]! + 12 * Math.floor(degree / 7);
};

// Each track: inst, min intensity (0 calm, 1 warm, 2 on fire), and either a drum string
// or notes as [step, degree offset from the bar's chord, length in steps].
export const SONGS: Record<string, Song> = {
  world: {
    bpm: 76, mode: 'dorian', root: 50, chords: [0, 6, 3, 4, 0, 2, 3, 6],
    tracks: [
      { inst: 'pad', min: 0, notes: [[0, 0, 16], [0, 2, 16], [0, 4, 16]] },
      { inst: 'bass', min: 0, notes: [[0, -7, 10], [10, -3, 6]] },
      { inst: 'bell', min: 0, every: 2, notes: [[4, 9, 4], [10, 11, 3], [13, 7, 3]] },
      { inst: 'pluck', min: 0, notes: [[0, 7, 2], [3, 9, 2], [6, 11, 2], [8, 9, 2], [11, 14, 2], [14, 11, 2]] },
      { inst: 'hat', min: 1, drum: '....x.......x...' },
    ],
  },
  quest: {
    bpm: 96, mode: 'minor', root: 45, chords: [0, 5, 2, 6],
    tracks: [
      { inst: 'pad', min: 0, notes: [[0, 7, 16], [0, 9, 16], [0, 11, 16]] },
      { inst: 'bass', min: 0, notes: [[0, 0, 3], [4, 0, 2], [8, 0, 3], [12, 4, 2]] },
      { inst: 'pluck', min: 0, notes: [[0, 14, 1], [2, 16, 1], [4, 18, 1], [6, 16, 1], [8, 14, 1], [10, 18, 1], [12, 21, 1], [14, 18, 1]] },
      { inst: 'kick', min: 1, drum: 'x.......x.......' },
      { inst: 'hat', min: 1, drum: '..x...x...x...x.' },
      { inst: 'snare', min: 2, drum: '....x.......x...' },
      { inst: 'lead', min: 2, notes: [[0, 14, 6], [6, 16, 2], [8, 18, 8]] },
    ],
  },
  boss: {
    bpm: 138, mode: 'phrygian', root: 40, chords: [0, 0, 1, 0, 0, 5, 1, 6],
    tracks: [
      { inst: 'bass', min: 0, notes: [[0, 0, 1], [2, 0, 1], [3, 0, 1], [4, 0, 1], [6, 0, 1], [8, 0, 1], [10, 0, 1], [11, 0, 1], [12, 1, 2], [14, 0, 1]] },
      { inst: 'kick', min: 0, drum: 'x..x..x.x..x..x.' },
      { inst: 'snare', min: 0, drum: '....x.......x..x' },
      { inst: 'hat', min: 0, drum: 'x.x.x.x.x.x.x.xx' },
      { inst: 'pad', min: 0, notes: [[0, 7, 16], [0, 11, 16]] },
      { inst: 'brass', min: 1, notes: [[0, 7, 3], [3, 7, 3], [6, 8, 2], [8, 7, 8]] },
      { inst: 'lead', min: 2, notes: [[0, 21, 2], [2, 22, 2], [4, 21, 2], [6, 18, 2], [8, 16, 4], [12, 18, 4]] },
    ],
  },
  interview: {
    bpm: 60, mode: 'minor', root: 43, chords: [0, 0, 5, 4],
    tracks: [
      { inst: 'pad', min: 0, notes: [[0, 0, 16], [0, 4, 16]] },
      { inst: 'kick', min: 0, drum: 'x..x............' },
      { inst: 'tick', min: 0, drum: 'x...x...x...x...' },
      { inst: 'bell', min: 0, every: 4, notes: [[8, 14, 8]] },
    ],
  },
};

export function eventsAt(song: Song, step: number, intensity = 0): Note[] {
  const bar = Math.floor(step / STEPS);
  const beat = step % STEPS;
  const chord = song.chords[bar % song.chords.length]!;
  const events: Note[] = [];
  for (const track of song.tracks) {
    if (track.min > intensity || (track.every && bar % track.every !== track.every - 1)) continue;
    if (track.drum) {
      if (track.drum[beat] === 'x') events.push({ inst: track.inst });
    } else {
      for (const [at, degree, length] of track.notes! as [number, number, number][]) {
        if (at === beat) events.push({ inst: track.inst, midi: pitch(song, chord + degree), length });
      }
    }
  }
  return events;
}

export const STINGERS: Record<string, [number, number][]> = {
  victory: [[62, 0], [66, 0.12], [69, 0.24], [74, 0.36], [78, 0.6], [81, 0.6]],
  defeat: [[57, 0], [53, 0.3], [50, 0.6], [45, 0.95]],
  levelup: [[67, 0], [71, 0.08], [74, 0.16], [79, 0.28], [83, 0.4]],
  boss: [[40, 0], [41, 0.45], [40, 0.9]],
};

// ---------- synthesis ----------
const LOOKAHEAD = 0.15;
const TICK_MS = 30;
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

type Voice = { wave: OscillatorType; gain: number; attack: number; release: number; cutoff: number; detune?: number; wet: number };
type Bus = { dry: GainNode; send: GainNode };

const VOICES: Record<string, Voice> = {
  pad: { wave: 'sawtooth', gain: 0.028, attack: 0.6, release: 0.9, cutoff: 900, detune: 9, wet: 0.7 },
  bass: { wave: 'triangle', gain: 0.17, attack: 0.01, release: 0.12, cutoff: 700, wet: 0.05 },
  pluck: { wave: 'triangle', gain: 0.06, attack: 0.005, release: 0.25, cutoff: 3200, wet: 0.45 },
  bell: { wave: 'sine', gain: 0.07, attack: 0.005, release: 1.6, cutoff: 8000, wet: 0.8 },
  lead: { wave: 'sawtooth', gain: 0.035, attack: 0.04, release: 0.2, cutoff: 2200, detune: 6, wet: 0.4 },
  brass: { wave: 'sawtooth', gain: 0.05, attack: 0.05, release: 0.18, cutoff: 1400, detune: 12, wet: 0.3 },
};

// Null until `unlock` builds them all at once.
let ctx: AudioContext | null = null;
let out: GainNode;
let reverb: ConvolverNode;
let noise: AudioBuffer;
let bus: Bus | null = null;
let timer: ReturnType<typeof setInterval> | undefined;
let theme: string | null = null;
let intensity = 0;
let step = 0;
let nextTime = 0;
let enabled = true;
let volume = 0.6;

function noiseBuffer(ctx: AudioContext, seconds: number, decay?: number) {
  const buffer = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (decay ? (1 - i / data.length) ** decay : 1);
  }
  return buffer;
}

function connect(node: AudioNode, target: Bus, wet: number) {
  const ctx = node.context;
  node.connect(target.dry);
  const send = ctx.createGain();
  send.gain.value = wet;
  node.connect(send).connect(target.send);
}

function tone(ctx: AudioContext, target: Bus, voice: Voice, midi: number, at: number, seconds: number) {
  const env = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = voice.cutoff;
  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(voice.gain, at + voice.attack);
  env.gain.setValueAtTime(voice.gain, at + Math.max(voice.attack, seconds));
  env.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(voice.attack, seconds) + voice.release);
  for (const cents of voice.detune ? [-voice.detune, voice.detune] : [0]) {
    const osc = ctx.createOscillator();
    osc.type = voice.wave;
    osc.frequency.value = hz(midi);
    osc.detune.value = cents;
    osc.connect(filter);
    osc.start(at);
    osc.stop(at + Math.max(voice.attack, seconds) + voice.release + 0.05);
  }
  filter.connect(env);
  connect(env, target, voice.wet);
}

function hit(ctx: AudioContext, target: Bus, inst: string, at: number) {
  const env = ctx.createGain();
  if (inst === 'kick') {
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(140, at);
    osc.frequency.exponentialRampToValueAtTime(42, at + 0.12);
    env.gain.setValueAtTime(0.35, at);
    env.gain.exponentialRampToValueAtTime(0.001, at + 0.22);
    osc.connect(env);
    osc.start(at);
    osc.stop(at + 0.25);
  } else {
    const drums: Record<string, [BiquadFilterType, number, number, number]> = { snare: ['bandpass', 1800, 0.16, 0.16], hat: ['highpass', 7000, 0.05, 0.05], tick: ['bandpass', 3500, 0.07, 0.03] };
    const [type, frequency, gain, length] = drums[inst]!;
    const source = ctx.createBufferSource();
    source.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    env.gain.setValueAtTime(gain, at);
    env.gain.exponentialRampToValueAtTime(0.001, at + length);
    source.connect(filter).connect(env);
    source.start(at, Math.random() * 0.5, length + 0.02);
  }
  connect(env, target, inst === 'snare' ? 0.25 : 0.05);
}

function makeBus(ctx: AudioContext): Bus {
  const dry = ctx.createGain();
  const send = ctx.createGain();
  dry.connect(out);
  send.connect(reverb);
  return { dry, send };
}

function fadeOut(old: Bus) {
  const now = old.dry.context.currentTime;
  for (const node of [old.dry, old.send]) {
    node.gain.setValueAtTime(node.gain.value, now);
    node.gain.linearRampToValueAtTime(0, now + 0.8);
  }
  setTimeout(() => { old.dry.disconnect(); old.send.disconnect(); }, 2500);
}

function schedule() {
  if (!ctx || !bus || !theme) return;
  const song = SONGS[theme]!;
  const stepSeconds = 60 / song.bpm / 4;
  // After a stall (sleep, background tab) skip ahead instead of playing a burst of missed notes.
  if (nextTime < ctx.currentTime) nextTime = ctx.currentTime + 0.05;
  while (nextTime < ctx.currentTime + LOOKAHEAD) {
    for (const e of eventsAt(song, step, intensity)) {
      if (e.midi === undefined) hit(ctx, bus, e.inst, nextTime);
      else tone(ctx, bus, VOICES[e.inst]!, e.midi, nextTime, e.length! * stepSeconds);
    }
    nextTime += stepSeconds;
    step++;
  }
}

function restart() {
  if (!ctx) return;
  clearInterval(timer);
  timer = undefined;
  if (bus) fadeOut(bus);
  bus = null;
  if (!enabled || !theme || document.hidden) return;
  bus = makeBus(ctx);
  step = 0;
  nextTime = ctx.currentTime + 0.1;
  timer = setInterval(schedule, TICK_MS);
}

export const music = {
  /** Browsers only allow audio after a click or key press, so call this from one. */
  unlock() {
    const Audio = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Audio) return;
    if (!ctx) {
      ctx = new Audio();
      const limiter = ctx.createDynamicsCompressor();
      limiter.connect(ctx.destination);
      out = ctx.createGain();
      out.gain.value = volume;
      out.connect(limiter);
      reverb = ctx.createConvolver();
      reverb.buffer = noiseBuffer(ctx, 2.4, 3);
      reverb.connect(out);
      noise = noiseBuffer(ctx, 1);
      document.addEventListener('visibilitychange', restart);
      restart();
    }
    ctx.resume();
  },
  play(name: string) {
    if (name === theme) return;
    theme = name;
    intensity = 0;
    restart();
  },
  intensity(level: number) {
    intensity = level;
  },
  setEnabled(value: boolean) {
    if (value === enabled) return;
    enabled = value;
    if (value) ctx?.resume();
    restart();
  },
  setVolume(value: number) {
    volume = value;
    if (ctx) out.gain.setTargetAtTime(value, ctx.currentTime, 0.05);
  },
  stinger(name: string) {
    if (!ctx || !enabled) return;
    const target = makeBus(ctx);
    for (const [midi, delay] of STINGERS[name]!) {
      tone(ctx, target, VOICES[name === 'boss' || name === 'defeat' ? 'brass' : 'bell']!, midi, ctx.currentTime + delay, 0.25);
    }
    setTimeout(() => { target.dry.disconnect(); target.send.disconnect(); }, 5000);
  },
};
