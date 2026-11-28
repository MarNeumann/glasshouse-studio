/**
 * Background music: the SoundCloud profile "chillpeach" through the official SoundCloud widget, controlled from
 * the ⋯ menu. Starts with the first click in the app — webviews don't allow sound
 * before a user gesture. The player itself stays invisible: we try to start right away (works where the browser
 * allows autoplay) and otherwise retry on every click / key press until it plays.
 */
const PROFILE = 'https://soundcloud.com/chillpeach';
const PREF = 'glasshouse.music.v1';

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

class Music {
  /** Sound is actually coming out (the player reports progress — its PLAY event also fires when the browser blocks audio). */
  playing = false;
  /** Play was requested and the player is starting. */
  starting = false;
  private widget: SCWidget | null = null;
  private ready: Promise<void> | null = null;
  private listeners = new Set<(playing: boolean) => void>();
  private startTimer = 0;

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

  private load(): Promise<void> {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      const holder = document.createElement('div');
      holder.className = 'music-player';
      const iframe = document.createElement('iframe');
      iframe.allow = 'autoplay; encrypted-media';
      iframe.title = 'Music — chillpeach on SoundCloud';
      iframe.src =
        'https://w.soundcloud.com/player/?url=' + encodeURIComponent(PROFILE) +
        '&auto_play=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=false&color=%23f7d453';
      holder.append(iframe);
      document.body.append(holder);
      const script = document.createElement('script');
      script.src = 'https://w.soundcloud.com/player/api.js';
      script.onload = () => {
        const SC = window.SC;
        if (!SC) return reject(new Error('SoundCloud API missing'));
        const w = SC.Widget(iframe);
        w.bind(SC.Widget.Events.READY, () => {
          this.widget = w;
          w.setVolume(35);
          resolve();
        });
        w.bind(SC.Widget.Events.PLAY_PROGRESS, () => {
          if (!this.playing) this.set(true);
        });
        w.bind(SC.Widget.Events.PAUSE, () => this.set(false));
        w.bind(SC.Widget.Events.FINISH, () => this.set(false));
      };
      script.onerror = () => reject(new Error('SoundCloud not reachable (offline?)'));
      document.head.append(script);
    });
    return this.ready;
  }

  /** Ask the player to start. Called synchronously from a click/key press whenever possible, so the browser allows sound. */
  private kick() {
    if (!this.widget) return;
    this.starting = true;
    this.widget.play();
    clearTimeout(this.startTimer);
    // Blocked by the browser → no progress → back to "not playing", the next click tries again.
    this.startTimer = window.setTimeout(() => {
      if (!this.playing) this.set(false);
    }, 2500);
  }

  async play() {
    localStorage.setItem(PREF, 'on');
    if (this.widget) return this.kick();
    this.starting = true;
    try {
      await this.load();
    } catch {
      this.starting = false;
      return;
    }
    this.kick();
  }

  pause() {
    localStorage.setItem(PREF, 'off');
    this.starting = false;
    this.widget?.pause();
    this.set(false);
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  /**
   * Autoplay: try as soon as the player is ready (works where the browser allows it), and otherwise start with
   * every click / key press until music really plays — or the user switches it off.
   */
  autostart() {
    if (!this.wanted) return;
    this.load().then(() => {
      if (this.wanted && !this.playing) this.kick();
    }, () => {});
    const go = () => {
      if (!this.wanted) return stop();
      if (this.playing) return stop();
      if (this.widget) this.kick();
    };
    const stop = () => {
      for (const ev of ['pointerdown', 'pointerup', 'keydown', 'touchend'] as const) window.removeEventListener(ev, go, true);
    };
    for (const ev of ['pointerdown', 'pointerup', 'keydown', 'touchend'] as const) window.addEventListener(ev, go, true);
  }
}

export const music = new Music();
