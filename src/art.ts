import cooperUrl from './assets/cooper.png';

const paths = {
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  arrow: '<path d="M6 18 18 6M8 6h10v10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  expand: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5"/>',
  shrink: '<path d="M4 9h5V4m11 5h-5V4M4 15h5v5m11-5h-5v5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
  goose: '<path d="M4 13c4 0 6 2 8 1 2-1 0-5 2-8 1-2 4-2 5 0l3 2-3 1c-1 1 2 5 0 8-2 4-11 4-14 1l-2-3v-2Z"/><path d="M15.5 7h.5m-8 9 4 1m-2 3v2m4-2v2"/>',
  rocket: '<path d="M7 16 5 14l3-5c4-5 8-6 13-6 0 5-1 9-6 13l-5 3-2-2m-1-7-3 1-2 4 4-1m8 3-1 4-4 1 1-4M7 18l-3 3"/><circle cx="15" cy="9" r="2"/>',
  meteor: '<circle cx="8" cy="16" r="4"/><path d="m8 9 6-7m0 9 7-8m-7 13 6-6m-13 6h.01"/>',
  flicker: '<path d="m13 2-8 12h6l-1 8 9-12h-6l1-8Z"/>',
  reset: '<path d="M4 10a8 8 0 0 1 14-4l2 3m0-5v5h-5m5 5a8 8 0 0 1-14 4l-2-3m0 5v-5h5"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 1 1 8 0v4"/>',
  rank: '<circle cx="12" cy="9" r="6"/><path d="m8 14-1 7 5-3 5 3-1-7"/>',
  chevron: '<path d="m7 10 5 5 5-5"/>',
} as const;

export type Icon = keyof typeof paths;
export const icon = (name: Icon, size = 17) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;

// Circular mark from Postman's official horizontal logo asset.
export const postmanMark = `<svg viewBox="0 0 115 115" aria-hidden="true">
  <circle cx="57.06" cy="58.1" r="51.39" fill="#fff"/>
  <path fill="#ff6c37" d="M89.63,29.34a.53.53,0,0,0-.2.16.61.61,0,0,0-.13.22.73.73,0,0,0,0,.25.72.72,0,0,0,.07.25,1.9,1.9,0,0,1,.19,1.1,2,2,0,0,1-.43,1,.61.61,0,0,0-.14.47.63.63,0,0,0,.24.43.64.64,0,0,0,.46.15.63.63,0,0,0,.44-.22,3.3,3.3,0,0,0,.74-1.71,3.26,3.26,0,0,0-.33-1.84.65.65,0,0,0-.37-.32A.71.71,0,0,0,89.63,29.34Z"/>
  <path fill="#ff6c37" d="M64.46,1.46A56.5,56.5,0,1,0,113.38,64.7,56.57,56.57,0,0,0,64.46,1.46ZM76.11,36.71a4,4,0,0,0-2.8,1.18l-21,21-4.48-4.48C68.52,33.77,72.26,33.57,76.11,36.71ZM53.17,59.59l20.94-20.9a2.92,2.92,0,0,1,4.78,1,3,3,0,0,1,.2,1.16A2.86,2.86,0,0,1,78.81,42a3,3,0,0,1-.71.95L55.94,62.36Zm1.56,3.27L49.54,64a.22.22,0,0,1-.18,0,.28.28,0,0,1-.14-.12.29.29,0,0,1,0-.18.38.38,0,0,1,.08-.17l3-3ZM41.51,60.7,47,55.18l4.15,4.13-9.34,2a.31.31,0,0,1-.23,0,.37.37,0,0,1-.17-.16.35.35,0,0,1,0-.22A.33.33,0,0,1,41.51,60.7ZM24.31,89.23a.33.33,0,0,1-.18-.08A.36.36,0,0,1,24,89a.27.27,0,0,1,0-.2.4.4,0,0,1,.09-.17l4.46-4.46,5.77,5.76Zm11.44-5.92a1.11,1.11,0,0,0-.48.5,1.05,1.05,0,0,0-.07.7l.95,4.07a.58.58,0,0,1,0,.37.55.55,0,0,1-.25.27.53.53,0,0,1-.37.07.59.59,0,0,1-.33-.15l-5.79-5.78L47.1,65.65l8.59-1.84,4.12,4.12c-5.93,5.17-14,10.35-24.06,15.37ZM60.64,67.17l-4-4L78.84,43.79a3.53,3.53,0,0,0,.56-.6c-.7,6.34-9.57,15.28-18.75,24ZM77.88,36.74a8.58,8.58,0,0,1,11.6-12.63L81.87,31.7a.71.71,0,0,0-.12.18.51.51,0,0,0,0,.44.71.71,0,0,0,.12.18l5.88,5.87a8.58,8.58,0,0,1-9.86-1.63Zm12.16,0a8,8,0,0,1-1.28,1L83.07,32.1l7.23-7.22A8.57,8.57,0,0,1,90,36.74Z"/>
</svg>`;

export const mailSymbol = (item?: string | null) => ({
  postcard: 'mail-postcard',
  airmail: 'mail-letter',
  parcel: 'mail-cube',
  webhook_gram: 'mail-zap',
  collection_crate: 'mail-crate',
  express_tube: 'mail-capsule',
}[item ?? ''] ?? 'mail-letter');

export const star = 'M0-9 2.8-3 9.5-2.7 4.5 1.8 6 8.4 0 5-6 8.4-4.5 1.8-9.5-2.7-2.8-3Z';
export const gleam = 'M0-8Q.8-.8 8 0 .8.8 0 8-.8.8-8 0-.8-.8 0-8Z';

export const mailArt = `
  <g id="mail-postcard" stroke-width="1.6">
    <rect x="1" y="2" width="46" height="31" rx="3" fill="#f3f8ff"/>
    <path d="${star}" fill="#ff6c37" stroke="none" transform="translate(14 18) scale(.8)"/>
    <path d="M25 7v21m6-7h10m-10 5h10" stroke="#8195a9"/>
    <rect x="36" y="7" width="6" height="7" rx="1" fill="#ff6c37" stroke="#ff6c37" stroke-dasharray="1 2"/>
  </g>
  <g id="mail-letter" stroke-width="1.6">
    <rect x="1" y="2" width="46" height="31" rx="3" fill="#f6fbff"/>
    <rect x="4" y="5" width="40" height="25" rx="1" fill="none" stroke="#ff6c37" stroke-width="2.7" stroke-dasharray="4 7"/>
    <rect x="4" y="5" width="40" height="25" rx="1" fill="none" stroke="#3cc9c1" stroke-width="2.7" stroke-dasharray="4 7" stroke-dashoffset="5.5"/>
    <path d="m4 28 13-13m27 13L31 15M4 6l17 14q3 2 6 0L44 6" fill="none" stroke="#43536e"/>
  </g>
  <g id="mail-cube" stroke-width="1.6">
    <path d="m5 9 17-8 21 9v17l-19 8L5 26Z" fill="#bd8353"/>
    <path d="m5 9 19 9 19-8-21-9Z" fill="#ffdaa3"/><path d="M5 9l19 9v17L5 26Z" fill="#eab57a"/>
    <path d="m12 6 20 9v10l6-3V13L18 3Z" fill="#fff0bd"/>
    <path d="m9 20 9 4m-9 0 7 3" stroke="#74523d"/>
  </g>
  <g id="mail-zap" stroke-width="1.6">
    <rect x="1" y="3" width="46" height="29" rx="3" fill="#ff803f"/>
    <path d="M2 28 17 15m29 13L31 15M2 6l20 15q2 1 4 0L46 6" fill="#ffaf56"/>
    <path d="M25 6 15 20h8l-3 12 13-17h-9l4-9Z" fill="#ffdf73"/>
    <path d="m3 1 3-2m35 35 3 2" stroke="#5ff5ff"/>
  </g>
  <g id="mail-crate" stroke-width="1.6">
    <path d="m4 9 19-8 21 9v17L24 35 4 26Z" fill="#364f79"/>
    <path d="m4 9 20 9 20-8-21-9Z" fill="#ff9b60"/><path d="M4 9l20 9v17L4 26Z" fill="#ff6c37"/>
    <path d="m8 10 17-7m-12 9 18-7m-13 9 18-7M9 13v13m5-11v13m5-11v13" stroke="#983f33"/>
    <path d="m29 27 3-5 6-4-1 7-4 4-1-2-3 2Z" fill="#f8fafc" stroke="none"/>
  </g>
  <g id="mail-capsule" stroke-width="1.6">
    <path d="m25 11 8-9 7-1-3 9m-8 12 8 2-8 6-8-3" fill="#ff6c37"/>
    <path d="M4 30c-6-10 13-24 34-23l6 8C36 28 10 38 4 30Z" fill="#dbe8f5"/>
    <path d="M4 30q-5-7 7-15l8 13Q7 34 4 30Z" fill="#ff6c37"/>
    <path d="m36 8 6-1 5 7-4 4Z" fill="#687f9b"/>
    <ellipse cx="27" cy="17" rx="5" ry="5.5" fill="#5edbeb" transform="rotate(35 27 17)"/>
  </g>`;

const eyes = (x: number, y: number, gap: number, radius = 4) => `<g fill="#13192c" stroke="none"><circle cx="${x - gap}" cy="${y}" r="${radius}"/><circle cx="${x + gap}" cy="${y}" r="${radius}"/></g>`;
const face = (y: number) => `<path class="mood-mouth" d="M-6 ${y}q6 5 12 0" fill="none"/><path class="mood-frown" d="M-7 ${y + 3}q7-7 14 0m-26-19 8 4m22 0 8-4" fill="none"/><path class="mood-smile" d="M-9 ${y - 2}h18q-8 14-18 0Z" fill="#3c2231"/>`;

export const helmet = (cy: number, r: number) => `<circle cy="${cy}" r="${r}" fill="url(#helmet-glass)" stroke="#98cee4"/><path d="M${-r * .7} ${cy - r * .46}q7-11 22-13" fill="none" stroke="#effcff" stroke-width="3"/><circle cx="${-r * .76}" cy="${cy - r * .27}" r="2.1" fill="#fff" stroke="none"/>`;

export const customerArt = `
  <g id="visitor-alien">
    <path d="M-25-63q-18 17-17 42 0 11 8 9l8-21m51-30q18 17 17 42 0 11-8 9l-8-21" fill="#50bb83"/>
    <path d="M-23-67q-13 22-12 42 0 12 10 15l1 7q4 11 18 5l2-17h11L10 2q13 5 17-5l1-8q8-6 7-17-2-26-12-39Z" fill="#58cc90"/>
    <path d="M-29-44q-5 24 6 30l2 10m45-42q7 24-4 32l-1 11" fill="none" stroke="#90e5b3" stroke-width="2.7"/>
    <path d="M-21-115q-7-10-10-17m52 17q8-10 11-17" stroke-width="9"/>
    <path d="M-21-115q-7-10-10-17m52 17q8-10 11-17" stroke="#6bdfa0" stroke-width="5"/>
    <circle cx="-32" cy="-136" r="6.3" fill="#88edb5"/><circle cx="33" cy="-136" r="6.3" fill="#88edb5"/>
    <path d="M-40-93c0-25 16-40 39-40 24 0 41 16 41 40 0 17-11 34-28 39-7 2-17 2-24 0-17-5-28-21-28-39Z" fill="#68d99d"/>
    <path d="M-38-88q10 29 38 29t38-29q-3 32-37 36-32-3-39-36Z" fill="#4fc487" stroke="none"/>
    <path d="M-32-101q4-18 22-24" fill="none" stroke="#baf8cd" stroke-width="3"/>
    <g fill="#f3fff8" stroke-width="1.8"><ellipse cx="-22" cy="-94" rx="9" ry="10"/><ellipse cx="22" cy="-94" rx="9" ry="10"/><ellipse cy="-102" rx="10" ry="10.8"/></g>
    <g fill="#141926" stroke="none"><ellipse cx="-22" cy="-94" rx="4.7" ry="5.3"/><ellipse cx="22" cy="-94" rx="4.7" ry="5.3"/><ellipse cy="-102" rx="5.2" ry="5.7"/></g>
    <g fill="#fff" stroke="none"><circle cx="-20" cy="-96" r="1.6"/><circle cx="24" cy="-96" r="1.6"/><circle cx="2" cy="-104" r="1.7"/></g>
    <g class="mood-mouth"><path d="M-14-77q14 6 28 0-2 14-14 14-10 0-14-14Z" fill="#222236"/><path d="M-7-66q7-6 14 0-7 5-14 0Z" fill="#ff9b9e" stroke="none"/></g>
    <path class="mood-smile" d="M-15-78q15 4 30 0-4 17-15 17-12 0-15-17Z" fill="#482339"/>
    <path class="mood-frown" d="M-9-67q9-9 18 0m-37-40 10 5m36 0 10-5" fill="none"/>
  </g>
  <g id="visitor-robot">
    <path d="M-25-57q-15 9-17 29m67-29q15 9 17 29m-27-4v22m-29-22v22" fill="none" stroke-width="13"/>
    <path d="M-25-57q-15 9-17 29m67-29q15 9 17 29m-27-4v22m-29-22v22" fill="none" stroke="#8fa9c1" stroke-width="8"/>
    <path d="m-39-40 7 3m-10 5 8 2m73-10-7 3m10 5-8 2m-53 12h9m19 0h9" fill="none" stroke="#536780" stroke-width="1.6"/>
    <path d="M-36-28q-8-5-11 2-4 10 5 12l1-6 5 2q4-2 0-10Zm72 0q8-5 11 2 4 10-5 12l-1-6-5 2q-4-2 0-10Z" fill="#c0d0e0"/>
    <path d="M-25 0q0-12 12-12 11 0 11 12Zm27 0q0-12 11-12 12 0 12 12Z" fill="#b9cddd"/>
    <path d="M-21-4h14m14 0h14" fill="none" stroke="#edf9ff" stroke-width="1.7"/>
    <rect x="-32" y="-62" width="64" height="43" rx="12" fill="#afc0d6"/>
    <path d="M-28-32v3q1 7 9 7h38q8 0 9-7v-3" fill="none" stroke="#758da8"/>
    <rect x="-19" y="-55" width="38" height="26" rx="4" fill="#377483"/>
    <path d="M-15-50h30v16h-30Z" fill="#99dfdd" stroke="none"/>
    <path d="m-14-42 5 1 4-6 5 9 4-5h3" fill="none" stroke="#fe8353" stroke-width="1.8"/>
    <circle cx="12" cy="-44" r="2.3" fill="#ff9767" stroke-width="1.4"/><circle cx="12" cy="-38" r="2.3" fill="#247a82" stroke-width="1.4"/>
    <path d="M0-111v-19" stroke-width="3.3"/><circle cy="-132" r="5.2" fill="#ff8d58"/>
    <rect x="-44" y="-105" width="88" height="21" rx="5" fill="#ff8654"/>
    <rect x="-37" y="-119" width="74" height="58" rx="13" fill="#b4c6dc"/>
    <path d="M-32-105v-2q0-7 8-7h38" fill="none" stroke="#f0f8ff" stroke-width="2.5"/>
    <rect x="-28" y="-110" width="56" height="41" rx="8" fill="#24374c"/>
    <path d="M-23-99v-1q0-5 6-5h12" fill="none" stroke="#45677c" stroke-width="1.6"/>
    <g fill="#72ecee" stroke="none"><rect x="-17" y="-96" width="6" height="10" rx="3"/><rect x="11" y="-96" width="6" height="10" rx="3"/></g>
    <g stroke="#72ecee" stroke-width="2.5">${face(-87)}</g>
  </g>
  <g id="visitor-dog">
    <g class="cooper-bob">
      <image href="${cooperUrl}" x="-51" y="-132" width="102" height="128" preserveAspectRatio="xMidYMid meet"/>
      <path class="mood-frown" d="M-51-105q5 1 5 7m9-7q-5 1-5 7m-9 9q5-1 5-6m9 6q-5-1-5-6" fill="none" stroke="#ff8156" stroke-width="2.5"/>
      <g class="mood-smile" fill="#ffd67c" stroke="none">
        <path d="${gleam}" transform="translate(-47 -104) scale(.8)"/>
        <path d="${gleam}" transform="translate(-58 -91) scale(.45)"/>
      </g>
    </g>
  </g>
  <g id="visitor-explorer">
    <path d="M-25-47q-15 7-13 27 4 9 12 4l5-15m45-16q15 7 13 27-4 9-12 4l-5-15" fill="#554888"/>
    <path d="M-25-49q-8 16-4 30l7 1-1 13q6 7 18 3l4-17h5L9-2q13 4 19-3l-3-15 5-4q0-17-7-24Z" fill="#9473d4"/>
    <path d="M-25-20h50m-27-22v21" fill="none" stroke="#574582"/><path d="m-23-8 17 1m14 0 17-1" stroke="#575182"/>
    ${helmet(-78,42)}
    <path d="M-32-78q-2-26 31-31 31 3 34 25 3 30-32 31-29 0-33-25Z" fill="#a986e2"/>
    <path d="M-30-41q29 8 60-2l-5-10q-22 5-50 0Z" fill="#344369"/>
    <rect x="-5" y="-47" width="10" height="4" rx="2" fill="#4ddcca" stroke="none"/>
    <path d="M-34-88h67" stroke="#383052" stroke-width="5"/>
    <g fill="#ffd46a" stroke="#241e3c"><path d="${star}" transform="translate(-16 -84) scale(1.38)"/><path d="${star}" transform="translate(16 -84) scale(1.38)"/></g>
    <path d="M-23-83h7l2-6m23 6h7l2-6" fill="none" stroke="#fff1b1" stroke-width="1.5"/>
    ${face(-64)}
  </g>`;

export const astronautArt = `
  <g id="postmanaut-body">
    <path d="M-45 54q-20 8-25 34l-4 18 148 2-5-21Q63 62 44 54Z" fill="#fff"/>
    <path d="M-55 73q-7 12-8 27m118-27q7 12 8 27" fill="none" stroke="#a9b8cb" stroke-width="2"/>
    <path d="m-61 68 10 6-6 10-10-5m128-11-10 6 6 10 10-5" fill="#ff6c37"/>
    <path d="M-43 91q-3 9-3 18m89-18q3 9 3 18" fill="none" stroke-width="2"/>
    <rect x="-17" y="79" width="42" height="26" rx="5" fill="#e1e9f1"/>
    <circle cx="14" cy="90" r="4" fill="#ff8150" stroke-width="1.8"/>
    <path d="M-44 53q44 17 88 0l-2 12q-43 19-84 0Z" fill="#ff6c37"/>
    <path d="M-37 59q37 13 74-1" fill="none" stroke="#ffc2a6" stroke-width="2.2"/>
  </g>
  <g id="postmanaut-helmet">
    <path d="M-56-15q-16 0-15 20v5q1 11 15 13m112-38q16 0 15 20v5q-1 11-15 13" fill="#c6d2e0"/>
    <path d="M-62-8q-5 3-5 14m129-14q5 3 5 14" stroke="#f8fcff" stroke-width="2" fill="none"/>
    <path d="M-61 0c0-39 25-63 61-63S61-39 61 0c0 33-21 62-61 62S-61 33-61 0Z" fill="#fff"/>
    <path d="M-60-1q2 56 60 57 57 0 60-57-1 65-60 65-58-1-60-65Z" fill="#cbd7e5" stroke="none"/>
    <path d="M-25-58q-3 9-1 19m51-20q3 9 1 19" fill="none" stroke="#141926" stroke-width="1.65"/>
    <path d="M-52-13q6-30 52-32 48 2 52 33l1 17q-2 49-53 50-52-1-53-49Z" fill="#ff9562"/>
    <path class="clerk-visor" d="M-46-13q7-25 46-26 40 1 46 27l1 16Q44 48 0 48-44 47-47 4Z" fill="#b95729" stroke="#372333" stroke-width="2.1"/>
    <path d="M-44-13q10-25 50-23 23 0 34 14-14-10-36-9-29-1-48 18Z" fill="#df7839" stroke="none"/>
    <path class="clerk-visor" d="M-43-3Q-5-2 10-22 22-5 43-3v10Q42 43 2 46q-40 0-45-37Z" fill="#ffd2b0" stroke="#793b2d" stroke-width="2"/>
    <path d="M-40-3q3 43 43 43 32-2 39-27-8 31-39 33-40 0-46-37Z" fill="#ffc299" stroke="none"/>
    <path d="M-40-13q5-11 17-15" fill="none" stroke="#fff3da" stroke-opacity=".86" stroke-width="4"/>
    <ellipse cx="-15" cy="-30" rx="3.5" ry="2.7" fill="#fff3da" stroke="none"/>
    <g class="clerk-awake" fill="#141926" stroke="none"><ellipse cx="-20" cy="11" rx="4.5" ry="5.2"/><ellipse cx="21" cy="11" rx="4.5" ry="5.2"/></g>
    <path class="clerk-awake" d="M-8 20q8 2 17 0-2 10-9 10-6 0-8-10Z" fill="#412339" stroke-width="1.7"/>
    <path class="clerk-awake" d="M-4 27q4-4 9 0-5 4-9 0Z" fill="#f59199" stroke="none"/>
    <path class="clerk-asleep" d="M-24 12q4 5 8 0m33 0q4 5 8 0m-29 12q4 4 8 0" fill="none" stroke-width="2"/>
    <path d="M-35 22h3m64 0h3" fill="none" stroke="#ed947c" stroke-width="3" opacity=".65"/>
  </g>
  <g id="postmanaut-hands">
    <path d="M-52 90q14-5 26 5l16 7q5 4 2 10-3 6-10 5l-20-4q-12-1-17-7Z" fill="#fff"/>
    <path d="M-47 91q-8 8-6 16l-6-4q-3-8 5-15Z" fill="#ff6c37"/>
    <path d="M-36 108l17 4q6 2 9-2" fill="none" stroke="#c7d8e6" stroke-width="2"/>
    <path d="m-16 91 5-2 10 28-5-3Z" fill="#ff8853" stroke-width="1.8"/>
  </g>`;
