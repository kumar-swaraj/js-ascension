// Tiny synth so the game needs no audio files.
let ctx: AudioContext | undefined;
const TUNES: Record<string, [number, number][]> = {
  good: [[660, 0], [880, 0.08]],
  bad: [[180, 0], [130, 0.1]],
  win: [[523, 0], [659, 0.1], [784, 0.2], [1046, 0.3]],
  trophy: [[784, 0], [988, 0.09], [1318, 0.18]],
};

export function play(name: string) {
  const Audio = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Audio) return;
  ctx ??= new Audio();
  ctx.resume();
  for (const [freq, at] of TUNES[name] ?? []) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t = ctx.currentTime + at;
    osc.type = name === 'bad' ? 'sawtooth' : 'triangle';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.08, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.2);
  }
}
