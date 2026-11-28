/**
 * Background music: the SoundCloud profile "chillpeach" through the official SoundCloud widget, controlled from
 * the ⋯ menu. Starts with the first click in the app — webviews don't allow sound
 * before a user gesture. If the webview still refuses to start the embedded player, a small visible player opens
 * so you can press play yourself.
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
  playing = false;
  /** Play was requested and the player is starting. */
  starting = false;
  private iframe: HTMLIFrameElement | null = null;
  private widget: SCWidget | null = null;
  private ready: Promise<void> | null = null;
  private listeners = new Set<(playing: boolean) => void>();
  private panel: HTMLElement | null = null;

  /** User preference: music on unless switched off. */
  get wanted() {
    return localStorage.getItem(PREF) !== 'off';
  }

  onChange(fn: (playing: boolean) => void) {
    this.listeners.add(fn);
  }

  private set(p: boolean) {
    this.playing = p;
    this.starting = false;
    for (const fn of this.listeners) fn(p);
  }

  private load(): Promise<void> {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      const holder = document.createElement('div');
      holder.className = 'music-player';
      const close = document.createElement('button');
      close.className = 'music-close';
      close.textContent = '×';
      close.title = 'Hide player';
      close.onclick = () => holder.classList.remove('show');
      const iframe = document.createElement('iframe');
      iframe.allow = 'autoplay; encrypted-media';
      iframe.title = 'Music — chillpeach on SoundCloud';
      iframe.src =
        'https://w.soundcloud.com/player/?url=' + encodeURIComponent(PROFILE) +
        '&auto_play=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=false&color=%23f7d453';
      holder.append(close, iframe);
      document.body.append(holder);
      this.iframe = iframe;
      this.panel = holder;
      const script = document.createElement('script');
      script.src = 'https://w.soundcloud.com/player/api.js';
      script.onload = () => {
        const SC = window.SC;
        if (!SC) return reject(new Error('SoundCloud API missing'));
        const w = SC.Widget(iframe);
        this.widget = w;
        w.bind(SC.Widget.Events.READY, () => {
          w.setVolume(35);
          resolve();
        });
        w.bind(SC.Widget.Events.PLAY, () => this.set(true));
        w.bind(SC.Widget.Events.PAUSE, () => this.set(false));
        w.bind(SC.Widget.Events.FINISH, () => this.set(false));
      };
      script.onerror = () => reject(new Error('SoundCloud not reachable (offline?)'));
      document.head.append(script);
    });
    return this.ready;
  }

  async play() {
    localStorage.setItem(PREF, 'on');
    this.starting = true;
    try {
      await this.load();
    } catch {
      return;
    }
    this.widget?.play();
    // If the webview blocks starting the embedded player, show it so a click inside can start it.
    setTimeout(() => {
      if (!this.playing) this.panel?.classList.add('show');
    }, 1500);
  }

  pause() {
    localStorage.setItem(PREF, 'off');
    this.starting = false;
    this.widget?.pause();
    this.panel?.classList.remove('show');
  }

  toggle() {
    if (this.playing || this.starting) this.pause();
    else this.play();
  }

  /** Start with the first user gesture (if the user hasn't switched music off). */
  autostart() {
    if (!this.wanted) return;
    this.load().catch(() => {});
    const go = () => {
      window.removeEventListener('pointerdown', go, true);
      window.removeEventListener('keydown', go, true);
      if (this.wanted && !this.playing) this.play();
    };
    window.addEventListener('pointerdown', go, true);
    window.addEventListener('keydown', go, true);
  }

  get loadedFrame() {
    return this.iframe;
  }
}

export const music = new Music();
