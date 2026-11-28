/**
 * Background music. Plays the audio files bundled from `apps/editor/music/` with a plain <audio> element (reliable:
 * starts right inside the first click, e.g. the "Let's go" button). Without bundled files it falls back to the
 * SoundCloud profile from `music.config.ts` through the official widget. Browsers never allow sound before the first
 * click / key press, so play attempts before that are retried on every gesture until music really runs.
 */
import { MUSIC_CONFIG } from './music.config.ts';

const PREF = 'glasshouse.music.v1';

const FILES: string[] = Object.entries(
  import.meta.glob('../music/*.{mp3,m4a,ogg,opus,wav}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>,
)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, url]) => url);

interface SCWidget {
  bind(event: string, fn: () => void): void;
  play(): void;
  pause(): void;
  setVolume(v: number): void;
}
declare global {
  interface Window {
    SC?: { Widget: ((el: HTMLIFrameElement) => SCWidget) & { Events: Record<string, string> } };
  }
}

/** One way of producing music: bundled files or the SoundCloud widget. */
interface Backend {
  /** Load what's needed (no sound yet). */
  prepare(): void;
  /** Start / resume; called synchronously from a gesture whenever possible. */
  start(): void;
  stop(): void;
}

class Music {
  /** Sound is actually coming out. */
  playing = false;
  /** Play was requested and the player is starting. */
  starting = false;
  private listeners = new Set<(playing: boolean) => void>();
  private startTimer = 0;
  private backend: Backend = FILES.length ? this.filesBackend() : this.soundcloudBackend();

  /** User preference: music on unless switched off. */
  get wanted() {
    return localStorage.getItem(PREF) !== 'off';
  }

  onChange(fn: (playing: boolean) => void) {
    this.listeners.add(fn);
  }

  private set(p: boolean) {
    this.starting = false;
    clearTimeout(this.startTimer);
    if (p === this.playing) return;
    this.playing = p;
    for (const fn of this.listeners) fn(p);
  }

  // ---------------------------------------------------------------- bundled files

  private filesBackend(): Backend {
    const order = FILES.slice();
    if (MUSIC_CONFIG.shuffle) {
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
    }
    let i = 0;
    const audio = new Audio();
    audio.preload = 'auto';
    audio.volume = MUSIC_CONFIG.volume;
    audio.src = order[0];
    audio.addEventListener('playing', () => this.set(true));
    audio.addEventListener('pause', () => this.set(false));
    audio.addEventListener('ended', () => {
      i = (i + 1) % order.length;
      audio.src = order[i];
      audio.play().catch(() => this.set(false));
    });
    audio.addEventListener('error', () => {
      // Skip a broken file.
      if (order.length > 1) {
        i = (i + 1) % order.length;
        audio.src = order[i];
        if (this.wanted && this.starting) audio.play().catch(() => this.set(false));
      }
    });
    return {
      prepare: () => audio.load(),
      start: () => {
        audio.play().catch(() => this.set(false));
      },
      stop: () => audio.pause(),
    };
  }

  // ---------------------------------------------------------------- SoundCloud fallback

  private soundcloudBackend(): Backend {
    let widget: SCWidget | null = null;
    let loading = false;
    let pending = false;
    const load = () => {
      if (loading) return;
      loading = true;
      const holder = document.createElement('div');
      holder.className = 'music-player';
      const iframe = document.createElement('iframe');
      iframe.allow = 'autoplay; encrypted-media';
      iframe.title = 'Music on SoundCloud';
      iframe.src =
        'https://w.soundcloud.com/player/?url=' + encodeURIComponent(MUSIC_CONFIG.soundcloud) +
        '&auto_play=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=false';
      holder.append(iframe);
      document.body.append(holder);
      const script = document.createElement('script');
      script.src = 'https://w.soundcloud.com/player/api.js';
      script.onload = () => {
        const SC = window.SC;
        if (!SC) return;
        const w = SC.Widget(iframe);
        w.bind(SC.Widget.Events.READY, () => {
          widget = w;
          w.setVolume(Math.round(MUSIC_CONFIG.volume * 100));
          if (pending && this.wanted) w.play();
        });
        // PLAY also fires when the browser blocks the audio; progress means it really plays.
        w.bind(SC.Widget.Events.PLAY_PROGRESS, () => {
          if (!this.playing) this.set(true);
        });
        w.bind(SC.Widget.Events.PAUSE, () => this.set(false));
        w.bind(SC.Widget.Events.FINISH, () => this.set(false));
      };
      document.head.append(script);
    };
    return {
      prepare: load,
      start: () => {
        load();
        pending = true;
        widget?.play();
      },
      stop: () => {
        pending = false;
        widget?.pause();
      },
    };
  }

  // ---------------------------------------------------------------- controls

  /** Ask the player to start. Blocked by the browser → back to "not playing"; the next click tries again. */
  play() {
    localStorage.setItem(PREF, 'on');
    this.starting = true;
    this.backend.start();
    clearTimeout(this.startTimer);
    this.startTimer = window.setTimeout(() => {
      if (!this.playing) this.set(false);
    }, 4000);
  }

  pause() {
    localStorage.setItem(PREF, 'off');
    this.backend.stop();
    this.set(false);
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  /** Get ready right away and start with the first click / key press (retrying on later ones until it plays). */
  autostart() {
    if (!this.wanted) return;
    this.backend.prepare();
    const events = ['pointerdown', 'pointerup', 'keydown', 'touchend'] as const;
    const stop = () => {
      for (const ev of events) window.removeEventListener(ev, go, true);
    };
    const go = () => {
      if (!this.wanted || this.playing) return stop();
      if (!this.starting) this.play();
    };
    for (const ev of events) window.addEventListener(ev, go, true);
    this.onChange((p) => p && stop());
  }
}

export const music = new Music();
