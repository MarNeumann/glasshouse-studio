/** Pip — the Glasshouse Studio owl: plump, plum-feathered, with big amber eyes in soft facial discs. */
export const PIP_SVG = `
<svg class="pip" viewBox="0 0 120 132" xmlns="http://www.w3.org/2000/svg" aria-label="Pip the owl">
  <defs>
    <radialGradient id="pip-body" cx="62%" cy="38%" r="70%">
      <stop offset="0" stop-color="#d9b2b0"/>
      <stop offset=".55" stop-color="#a97488"/>
      <stop offset="1" stop-color="#5e2c63"/>
    </radialGradient>
    <radialGradient id="pip-disc" cx="50%" cy="45%" r="55%">
      <stop offset="0" stop-color="#fbeee6"/>
      <stop offset=".75" stop-color="#f1d6cc"/>
      <stop offset="1" stop-color="#d8a7a2"/>
    </radialGradient>
    <radialGradient id="pip-iris" cx="45%" cy="40%" r="60%">
      <stop offset="0" stop-color="#ffd25e"/>
      <stop offset=".7" stop-color="#f3a12c"/>
      <stop offset="1" stop-color="#c8641a"/>
    </radialGradient>
    <clipPath id="pip-belly-clip"><ellipse cx="62" cy="92" rx="30" ry="30"/></clipPath>
  </defs>
  <ellipse cx="60" cy="127" rx="34" ry="4.5" fill="#000" opacity=".13"/>
  <!-- ear tufts -->
  <path d="M30 36 C26 28 25 20 19 13 C29 14 37 20 42 29 Z" fill="#6a3270"/><path d="M27 27 C25 22 23 18 20 15" stroke="#8d4f92" stroke-width="1.2" fill="none"/>
  <path d="M90 35 C94 27 96 19 102 12 C92 13 84 19 78 28 Z" fill="#b98892"/><path d="M93 26 C95 21 97 17 100 14" stroke="#d6aeb4" stroke-width="1.2" fill="none"/>
  <!-- plump body -->
  <ellipse cx="60" cy="74" rx="46" ry="50" fill="url(#pip-body)"/>
  <!-- wings -->
  <path d="M15 66 C7 88 13 110 30 118 C27 98 26 82 28 64 Z" fill="#5a2860"/>
  <path d="M20 92 c4 3 7 3 10 0 M19 101 c4 3 7 3 10 0 M21 110 c4 3 7 3 9 0" stroke="#7d4483" stroke-width="2" fill="none" stroke-linecap="round"/>
  <path d="M105 66 C113 88 107 110 90 118 C93 98 94 82 92 64 Z" fill="#8a5878"/>
  <!-- scalloped belly feathers -->
  <g clip-path="url(#pip-belly-clip)">
    <rect x="30" y="60" width="64" height="64" fill="#f3ddd2"/>
    <g fill="#ecd0c6" stroke="#d6aea6" stroke-width="1.2">
      <path d="M36 76 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0"/>
      <path d="M30 86 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0"/>
      <path d="M36 96 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0"/>
      <path d="M30 106 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0"/>
      <path d="M36 116 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0 a6 6 0 0 0 12 0"/>
    </g>
  </g>
  <!-- big facial discs -->
  <circle cx="40" cy="46" r="21" fill="url(#pip-disc)"/>
  <circle cx="82" cy="45" r="22" fill="url(#pip-disc)"/>
  <g stroke="#e3bdb4" stroke-width=".8" opacity=".7">
    <path d="M40 27 v6 M24 38 l5 3 M24 55 l5 -3 M56 38 l-5 3 M30 63 l3 -4"/>
    <path d="M82 25 v6 M65 37 l5 3 M99 37 l-5 3 M66 55 l5 -3 M98 55 l-5 -3"/>
  </g>
  <!-- eyes -->
  <g class="pip-eyes">
    <circle cx="41" cy="47" r="13" fill="url(#pip-iris)" stroke="#5a2a1a" stroke-width="1.6"/>
    <circle cx="81" cy="46" r="13.5" fill="url(#pip-iris)" stroke="#5a2a1a" stroke-width="1.6"/>
    <g class="pip-pupils">
      <circle cx="42" cy="48" r="8.5" fill="#1d120c"/>
      <circle cx="80" cy="47" r="8.8" fill="#1d120c"/>
      <circle cx="45.5" cy="44" r="2.6" fill="#fff"/>
      <circle cx="83.5" cy="43" r="2.7" fill="#fff"/>
      <circle cx="39.5" cy="51" r="1" fill="#fff" opacity=".7"/>
      <circle cx="77.5" cy="50" r="1" fill="#fff" opacity=".7"/>
    </g>
  </g>
  <!-- beak -->
  <path d="M57 56 C58 52 64 52 65 56 L61.5 66 Z" fill="#e9863a" stroke="#b8571e" stroke-width="1"/>
  <!-- talons -->
  <g fill="#e08a3e" stroke="#a9511c" stroke-width="1">
    <path d="M44 118 c-2 4 -4 7 -6 8 c3 0 6 -2 8 -6 Z"/>
    <path d="M50 119 c0 4 -1 7 -3 9 c3 -1 5 -4 6 -8 Z"/>
    <path d="M72 119 c0 4 1 7 3 9 c-3 -1 -5 -4 -6 -8 Z"/>
    <path d="M78 118 c2 4 4 7 6 8 c-3 0 -6 -2 -8 -6 Z"/>
  </g>
</svg>`;
