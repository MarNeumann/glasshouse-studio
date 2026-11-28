# Background music

Drop audio files (`.mp3`, `.m4a`, `.ogg`, `.opus`, `.wav`) into this folder. They are picked up automatically
at build time, bundled with the app (web + Tauri) and played as background music. Only add music you have the
rights to publish. Order, volume and the fallback are set in `src/music.config.ts`.

While this folder has no audio files, the app falls back to the SoundCloud profile from the config (official widget).
