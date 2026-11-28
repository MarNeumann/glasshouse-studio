/**
 * Whimsical sound design, synthesised with WebAudio (no audio files): plops, pops, glassy tinks, soft ticks,
 * whooshes, a little chime, and Pip's babble. Everything is quiet and short; the audio context starts on the
 * first user gesture (browser rule). Muting is remembered.
 */
const MUTE_KEY = 'glasshouse.muted.v1';

class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private last = new Map<string, number>();
  muted = localStorage.getItem(MUTE_KEY) === '1';

  constructor() {
    const unlock = () => {
      this.ensure();
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
  }

  setMuted(m: boolean) {
    this.muted = m;
    localStorage.setItem(MUTE_KEY, m ? '1' : '0');
  }

  private ensure(): AudioContext | null {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    }
    try {
      this.ctx = new AudioContext();
    } catch {
      return null;
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = 1.0;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 0.5;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return this.ctx;
  }

  /** Avoid machine-gun repeats of the same sound. */
  private gate(name: string, ms: number): boolean {
    const now = performance.now();
    if (now - (this.last.get(name) ?? 0) < ms) return false;
    this.last.set(name, now);
    return true;
  }

  private tone(o: { f: number; to?: number; dur: number; vol: number; type?: OscillatorType; delay?: number; attack?: number }) {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx || !this.master || ctx.state !== 'running') return;
    const t0 = ctx.currentTime + (o.delay ?? 0);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(o.f, t0);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t0 + o.dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.vol, t0 + (o.attack ?? 0.008));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + o.dur + 0.02);
  }

  private hiss(o: { dur: number; vol: number; from: number; to: number; q?: number }) {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx || !this.master || !this.noise || ctx.state !== 'running') return;
    const t0 = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = o.q ?? 1.2;
    f.frequency.setValueAtTime(o.from, t0);
    f.frequency.exponentialRampToValueAtTime(o.to, t0 + o.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.vol, t0 + o.dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t0);
    src.stop(t0 + o.dur + 0.02);
  }

  /** Something appears: a round, bubbly plop. */
  plop() {
    if (!this.gate('plop', 60)) return;
    this.tone({ f: 340, to: 760, dur: 0.11, vol: 0.32 });
    this.tone({ f: 900, to: 1300, dur: 0.07, vol: 0.06, delay: 0.05 });
  }
  /** Something goes away: a lower, falling plop. */
  drop() {
    if (!this.gate('drop', 80)) return;
    this.tone({ f: 520, to: 140, dur: 0.16, vol: 0.3 });
  }
  /** Speech bubble vanishing: a quick, falling "blop" with a little puff of air. */
  bubbleOut() {
    if (!this.gate('bubbleOut', 120)) return;
    this.tone({ f: 720, to: 230, dur: 0.12, vol: 0.22, attack: 0.004 });
    this.hiss({ dur: 0.1, vol: 0.05, from: 2600, to: 900, q: 1.2 });
  }
  /** Speech bubble appearing: a round, rising "plop" with a bubbly overtone. */
  bubbleIn() {
    if (!this.gate('bubbleIn', 120)) return;
    this.tone({ f: 260, to: 820, dur: 0.13, vol: 0.26, attack: 0.006 });
    this.tone({ f: 1250, to: 1650, dur: 0.08, vol: 0.07, delay: 0.07, attack: 0.003 });
    this.tone({ f: 1650, to: 2100, dur: 0.06, vol: 0.04, delay: 0.12, attack: 0.003 });
  }
  /** Buttons and chips: a tiny soft pop. */
  pop() {
    if (!this.gate('pop', 40)) return;
    this.tone({ f: 620 + Math.random() * 80, to: 980, dur: 0.06, vol: 0.12 });
  }
  /** Drag steps (sizes changing): a very small tick. */
  tick() {
    if (!this.gate('tick', 35)) return;
    this.tone({ f: 1800 + Math.random() * 200, dur: 0.025, vol: 0.05, type: 'triangle', attack: 0.002 });
  }
  /** Painting glass: a glassy tink. */
  tink() {
    if (!this.gate('tink', 50)) return;
    const f = 1900 + Math.random() * 500;
    this.tone({ f, dur: 0.35, vol: 0.12, attack: 0.003 });
    this.tone({ f: f * 2.76, dur: 0.22, vol: 0.04, attack: 0.003 });
  }
  /** Undo / view changes: a soft whoosh. */
  whoosh() {
    if (!this.gate('whoosh', 120)) return;
    this.hiss({ dur: 0.22, vol: 0.09, from: 600, to: 2400, q: 0.8 });
  }
  /** Popovers & menus opening: a bubbly bloop. */
  bloop() {
    if (!this.gate('bloop', 80)) return;
    this.tone({ f: 260, to: 520, dur: 0.12, vol: 0.18 });
  }
  /** Success: a little rising chime. */
  chime() {
    if (!this.gate('chime', 300)) return;
    [784, 988, 1175, 1568].forEach((f, i) => this.tone({ f, dur: 0.5, vol: 0.09, delay: i * 0.07, attack: 0.004 }));
  }
  /** Sparkle: app ready, big moments. */
  sparkle() {
    if (!this.gate('sparkle', 500)) return;
    [1318, 1760, 2093, 2637, 3136].forEach((f, i) => this.tone({ f, dur: 0.3, vol: 0.05, delay: i * 0.05, attack: 0.003 }));
  }
  /** Pip talking: chirpy babble, a blip every few letters. */
  babble() {
    if (!this.gate('babble', 55)) return;
    const f = 700 + Math.random() * 380;
    this.tone({ f, to: f * (Math.random() < 0.5 ? 1.15 : 0.9), dur: 0.05, vol: 0.07, type: 'triangle', attack: 0.004 });
  }
}

export const sfx = new Sfx();
