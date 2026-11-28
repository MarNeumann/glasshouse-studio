/**
 * Background music settings — edit before deploying.
 *
 * Tracks: every audio file in `apps/editor/music/` (.mp3 .m4a .ogg .opus .wav) is bundled automatically.
 * Without any files there, the SoundCloud profile below plays through the official widget instead.
 */
export const MUSIC_CONFIG = {
  /** Play the files in random order (true) or alphabetically by file name (false). */
  shuffle: true,
  /** 0…1 */
  volume: 0.18,
  /** Fallback when `apps/editor/music/` has no audio files. */
  soundcloud: 'https://soundcloud.com/chillpeach',
};
