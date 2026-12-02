import type { Customer, OfficeEvent, OfficeSnapshot, Station } from '../server/office';
import { astronautArt, customerArt, gleam, helmet, mailArt, mailSymbol, star } from './art';

import stageBackdropUrl from './assets/stage-backdrop.webp';

// Coordinates follow the window, counter lip, and pad centers in the 960 × 640 artwork.
const windowGlass = 'M107 316C109 238 132 185 183 151 257 104 371 94 480 94c112 0 220 12 296 59 51 31 73 84 75 163Z';
const stationSlots = [
  { id: 'scale', label: 'Zero-G Scale', x: 261, y: 376, pillY: -106, itemY: -63 },
  { id: 'press-1', label: 'Stamper 1', x: 360, y: 382, pillY: -83, itemY: -32 },
  { id: 'press-2', label: 'Stamper 2', x: 578, y: 382, pillY: -83, itemY: -32 },
  { id: 'chute', label: 'Rocket Chute', x: 675, y: 376, pillY: -104, itemY: -59 },
] as const;
const docks = [162, 373, 587, 794];
const jarMouth = [761, 300];
const airlockMouth = [877, 403];
const helmetSide = [552, 233];

const stampBase = `
  <path d="M-36-5-27-23h50L36-9v9l-7 6h-65Z" fill="#4a647d"/>
  <path d="M-36-5-27-23h50L36-9l-7 7h-65Z" fill="#8bbecb"/>
  <path d="m-28-9 7-11h42l9 11-4 4h-53Z" fill="#379b9f" stroke="#367780" stroke-width="1.7"/>
  <path d="m-23-11 5-9h36l7 9Z" fill="#91ebed" stroke="#55e8eb" stroke-width="1.8"/>
  <path d="M-31-1h56" stroke="#a9fbf4" stroke-width="2.1"/>
  <circle class="station-led" cx="30" cy="0" r="1.8" fill="#63f5e1" stroke="none"/>`;
const plunger = `${stampBase}
  <g class="piston">
    <path d="M-7-40H8L4-21q-5 4-9 0Z" fill="#b9c9d6"/>
    <path d="M-19-43h38v9q-2 7-19 7-17 0-19-7Z" fill="#e05b31"/>
    <ellipse cy="-43" rx="19" ry="6" fill="#ff8758"/>
    <path d="M-14-43q13-4 25-2" fill="none" stroke="#ffc19e" stroke-width="1.8"/>
  </g>`;
const handle = `${stampBase}
  <g class="piston">
    <path d="M-18-22h36v9h-36Z" fill="#cb704a"/>
    <path d="M-8-26q4-6-1-16c-6-10-2-17 8-17 10 0 14 7 9 17q-5 10 0 16l7 2v5h-30v-5Z" fill="#ff8050"/>
    <path d="M-7-46q-3-7 4-9" fill="none" stroke="#ffba99" stroke-width="2.4"/>
  </g>`;
const scale = `
  <path d="m-46-11 16-16h55l21 8v14L31 5l-64-4-13-5Z" fill="#4f627d"/>
  <path d="m-46-11 16-16h55l21 8-15 13-65-1Z" fill="#9cabc0"/>
  <path d="M-38-5l11 1" stroke="#c6d6e7" stroke-width="2"/>
  <ellipse cx="1" cy="-18" rx="29" ry="10" fill="#194e67"/>
  <g class="holo">
    <path d="M-24-77v58c0 12 50 12 50 0v-58Z" fill="url(#holo)" stroke="none"/>
    <ellipse cx="1" cy="-77" rx="25" ry="7" fill="#54e1e9" fill-opacity=".12" stroke="#5ef2f2" stroke-width="2"/>
    <path d="M-24-77v58m50-58v58" fill="none" stroke="#5ef2f2" stroke-width="2"/>
    <ellipse cx="1" cy="-19" rx="25" ry="7" fill="#82f9f4" fill-opacity=".42" stroke="#7cf9f8" stroke-width="2"/>
    <g class="holo-parcel" fill="#b4f7f1" fill-opacity=".35" stroke="#bafbf8" stroke-opacity=".88" stroke-width="1.1">
      <path d="m-7-55 8-4 8 4v8l-8 5-8-5Z"/><path d="m-7-55 8 4 8-4m-8 4v9" fill="none"/>
    </g>
    <path d="M-14-64v5m-2.5-2.5h5m21 19v4m-2-2h4m-8-27v3m-1.5-1.5h3" stroke="#bbffff" stroke-width="1.2"/>
  </g>`;
const chute = `
  <path d="m-44-11 15-17h52l21 12v13l-62 7-26-8Z" fill="#596b87"/>
  <path d="m-44-11 15-17h52l21 12-61 8Z" fill="#a3b2c8"/>
  <path d="m-33-14 10-12h43l12 10-50 6Z" fill="#1e273e"/>
  <path d="M-26-73h50l-5 55-39 4Z" fill="#5a6e89"/>
  <path d="M-21-66h38l-3 46-31 4Z" fill="#98abc2" stroke="none"/>
  <path d="M-18-63h6l2 36-6 2Z" fill="#c6dae8" stroke="none"/>
  <path d="M-14-17v-6q1-4 6-7l4-13q5-10 14-7 8 1 11 15l4 14Z" fill="#bd582f"/>
  <path d="M1-36q2-9 7-10" fill="none" stroke="#ff9b66" stroke-width="2"/>
  <path d="M-32-82q5-7 31-7 27 0 32 7 5 5 2 12-3 8-34 8-30 0-33-8-2-7 2-12Z" fill="#3b4c66"/>
  <path d="M-28-78q5-5 27-5 22 0 28 5" fill="none" stroke="#c4d1e4" stroke-width="1.8"/>
  <path d="M-10-74h20" stroke="#ff9564" stroke-width="2.5"/>
  <path class="chute-glow" d="M-19-63H15l-3 36-25 3Z" fill="#ff9a54" stroke="none"/>
  <circle class="station-led" cx="18" cy="-74" r="2" fill="#6cebdf" stroke="none"/>`;
const machines = [scale, plunger, handle, chute];

function stationMarkup(slot: typeof stationSlots[number], index: number) {
  return `<g id="${slot.id}" class="station" data-status="idle" transform="translate(${slot.x} ${slot.y})" role="button" aria-label="${slot.label}" aria-disabled="true" tabindex="-1">
    <title>${slot.label}</title><rect class="station-hit" x="-46" y="${slot.pillY}" width="92" height="${12 - slot.pillY}" rx="14" fill="transparent" stroke="transparent"/>
    <ellipse cy="3" rx="44" ry="7" fill="#7b94b0" stroke="none" opacity=".27"/>
    <g class="machine-art">${machines[index]}</g>
    <g class="station-item" transform="translate(-10 ${slot.itemY}) scale(.44)"><g><use class="station-mail" href="#mail-letter"/></g></g>
    <g class="ready-sparkles" fill="#fff0a1" stroke="none"><path d="${gleam}" transform="translate(22 ${slot.itemY - 5}) scale(.62)"/><path d="${gleam}" transform="translate(-25 ${slot.itemY + 9}) scale(.43)"/></g>
    <g class="station-sparks" stroke="#ffaf66" fill="none" stroke-width="2.5"><path d="m-18-66-7-8m33 6 8-8m-3 15 11-3m-3 14 9 2"/></g>
    <g class="station-smoke" fill="#3d4055" stroke="none"><circle cx="-6" cy="-61" r="7"/><circle cx="-11" cy="-69" r="9"/><circle cx="-1" cy="-79" r="7"/></g>
    <g class="station-readout" transform="translate(-34 ${slot.pillY})">
      <rect width="68" height="27" rx="12" fill="#181f31" stroke="#64748b" stroke-width="1.4"/>
      <text x="34" y="12.5" class="station-time" text-anchor="middle"></text>
      <rect x="11" y="21" width="46" height="2" rx="1" fill="#3c465d" stroke="none"/>
      <rect class="station-progress" x="11" y="21" width="0" height="2" rx="1" stroke="none"/>
    </g>
  </g>`;
}

function dockMarkup(x: number, index: number) {
  const lastPad = index === docks.length - 1;
  const bubbleTail = lastPad ? 'H64l-12 11 2-11' : 'H26L12 62l1-11';
  return `<g class="customer-slot" data-customer-slot="${index}" transform="translate(${x} 586)">
    <title>Empty docking pad</title>
    <g class="visitor-slot" visibility="hidden">
      <ellipse cy="5" rx="33" ry="7" fill="#172334" fill-opacity=".38" stroke="none"/>
      <g class="visitor" data-mood="waiting"><use class="visitor-character" href="#visitor-alien"/>
        <path class="anger-mark" d="M-33-139q-15-17-12-5t17-8q0-9-9 2t7 2m-21-9-4-4m25 1 4-5" fill="none" stroke="#ff805f" stroke-width="3"/>
      </g>
      <g class="visitor-order" transform="translate(${lastPad ? -55 : 38} -177)">
        <path d="M10 0h59a10 10 0 0 1 10 10v31a10 10 0 0 1-10 10${bubbleTail}H10A10 10 0 0 1 0 41V10A10 10 0 0 1 10 0Z" fill="#fff" stroke-width="2.3"/>
        <use class="visitor-mail" href="#mail-letter" transform="translate(8 8) scale(.93)"/>
        <path d="M54 11h15v23H54Z" fill="#ffad86" stroke="#26364b" stroke-width="1.5" stroke-dasharray="2 2"/>
        <path d="${star}" transform="translate(61.5 22) scale(.43)" fill="#fff4e8" stroke="none"/>
        <rect x="9" y="42" width="60" height="3" rx="1.5" fill="#dbe4ed" stroke="none"/>
        <rect class="visitor-patience" x="9" y="42" width="60" height="3" rx="1.5" fill="#149d94" stroke="none"/>
      </g>
    </g>
  </g>`;
}

const stars = [[178, 200], [389, 182], [460, 227], [559, 136], [615, 249], [812, 275]].map(([x, y], i) =>
  `<path class="star-twinkle" d="${gleam}" fill="${i % 2 ? '#ffdb9a' : '#f1faff'}" transform="translate(${x} ${y}) scale(.${i % 2 ? 8 : 9})" style="--star-delay:${-i * .71}s"/>`,
).join('');
const meteors = Array.from({ length: 13 }, (_, i) =>
  `<path class="meteor-streak" d="M0 0l38-25" transform="translate(${70 + (i * 157) % 825} ${71 + (i * 91) % 210})" stroke="url(#${i % 3 ? 'meteor-cyan' : 'meteor-gold'})" style="--meteor-delay:${-i * .23}s"/>`,
).join('');
const rocket = `<g class="mail-rocket">
    <path d="M678 193c63 16 81 53 34 104" fill="none" stroke="url(#rocket-trail)" stroke-width="15"/>
    <g transform="translate(626 181) rotate(199)">
      <path class="rocket-flame" d="M-31-5q-14-9-33 5 19 14 33 5Z" fill="#ff8a37" stroke="#ffb258" stroke-width="1.75"/>
      <path d="M-32-3q-11-3-22 3 10 6 22 3Z" fill="#fff2a1" stroke="none"/>
      <path d="m-25-9-11-13q14-3 24 11m-13 20-11 13q14 3 24-11" fill="#ff8654"/>
      <path d="M-29-8h-12v16h12" fill="#9aafc9" stroke-width="2"/>
      <path d="M-31-10q34-18 65 10Q7 24-31 10Z" fill="#fff6ec" stroke-width="2.2"/>
      <path d="M-28 4q26 10 54-3l8-1Q7 24-31 10Z" fill="#cbd4e4" stroke="none"/>
      <path d="M17-10q10 3 17 10-8 8-17 11-5-11 0-21Z" fill="#ff6c37" stroke-width="2"/>
      <circle cx="2" cy="0" r="7" fill="#234865" stroke-width="1.7"/><circle cx="2" cy="0" r="4.3" fill="#90dbf0" stroke="none"/>
      <path d="m-22 0 11-3q7 1 2 4l-16 5Z" fill="#ff9d70" stroke-width="1.4"/>
    </g>
  </g>`;
const shuttle = `<g class="shuttle-art"><g transform="translate(-102 173) rotate(-9)">
    <path class="shuttle-flames" d="M-46-13h-14l-25 8 25 5h14m-1 7h-14l-25 7 26 6h13" fill="#ffc76d"/>
    <path d="M-33-16h-24V4h14m10-1h-24v19h20" fill="#829ebb"/>
    <path d="M-34-27h68q20 0 32 20l5 22q-2 12-14 13h-91q-12-2-12-14v-26q0-14 12-15Z" fill="#ff6c37"/>
    <path d="M-42-10q2-9 12-10h47v31h-60Z" fill="#f2f7ff"/>
    <circle cx="-13" cy="-5" r="11" fill="#ff6c37" stroke="none"/><path d="m-20 1 11-11 3 2-12 11Z" fill="#fff" stroke="none"/>
    <path d="M30-18h12q11 0 16 10l5 9H29Z" fill="#70e0ec"/>
    <path d="m43-15-10 12m17-9-8 12" stroke="#c7fcff" stroke-width="2"/>
    <path d="m-10 8-42 22 27 2L8 16Z" fill="#edf6fa"/><path d="M7 25h58" stroke="#242840" stroke-width="6"/>
    <circle cx="47" cy="14" r="4" fill="#ffdc8c"/><circle cx="63" cy="12" r="3" fill="#ffe2a3"/>
    <rect x="-32" y="-46" width="98" height="14" rx="7" fill="#172336" stroke="#61e3db" stroke-width="1"/>
    <text x="17" y="-36" text-anchor="middle" class="effect-caption">EXPRESS MAIL</text>
  </g></g>`;

const coin = `<g id="star-coin"><circle r="11" fill="#ffc450" stroke="#674130" stroke-width="1.7"/><circle r="8.5" fill="#ffdf72" stroke="#efa230" stroke-width="1.4"/><path d="${star}" transform="scale(.6)" fill="#df9429" stroke="none"/><path d="M-7-5q2-3 5-3" stroke="#fff4b6" stroke-width="1.3" fill="none"/></g>`;
const jar = `<g transform="translate(${jarMouth[0]} ${jarMouth[1] + 30})">
  <title>Star-Coin Jar</title>
  <ellipse cy="41" rx="33" ry="7" fill="#627d9b" stroke="none" opacity=".29"/>
  <g class="jar-art">
    <path d="M-19-24q-11 5-11 16v34q0 12 30 12t30-12V-8q0-12-11-16Z" fill="url(#jar-glass)" stroke="#315c73"/>
    <g class="jar-coins">
      ${[[-15, 23, .86], [1, 26, .95], [16, 22, .83], [0, 14, 1], [15, 5, .88], [-15, 8, .91], [-3, -1, .84], [10, -5, .88]].map(([x, y, size]) =>
        `<use href="#star-coin" transform="translate(${x} ${y}) scale(${size})" visibility="hidden"/>`).join('')}
    </g>
    <path d="M-22-12q-3 4-3 9v20m49-29v25" fill="none" stroke="#e1ffff" stroke-width="2.8" opacity=".83"/>
    <path d="M-24 29q26 10 48-1" stroke="#93f3ea" stroke-width="1.8" fill="none"/>
    <path d="M-24-30h48v7q0 7-24 7t-24-7Z" fill="#71c4d2" stroke="#315c73" stroke-width="2"/>
    <ellipse cy="-30" rx="24" ry="6.8" fill="#b9f1f3" stroke="#315c73" stroke-width="2"/>
    <ellipse cy="-30" rx="18" ry="3.3" fill="#365469" stroke="none"/>
  </g>
  <g class="jar-floating-coin" visibility="hidden"><use href="#star-coin" y="-58" transform="scale(1.05)"/></g>
</g>`;
const bell = `<g class="scene-bell" transform="translate(177 361)" role="button" tabindex="0" aria-label="Knock knock">
  <title>Service bell</title><rect x="-35" y="-39" width="70" height="62" rx="14" class="bell-hit" fill="transparent" stroke="transparent"/>
  <ellipse cy="12" rx="33" ry="8" fill="#627d9b" stroke="none" opacity=".28"/>
  <g class="bell-art" stroke="#402a2b">
    <path d="M-25 2h50l4 7q-1 10-29 10-29 0-29-10Z" fill="#b75232"/>
    <ellipse cy="7" rx="27" ry="9" fill="#f58945"/>
    <path d="M-23 4q2-27 23-28 21 1 23 28Q0 14-23 4Z" fill="url(#bell-glaze)"/>
    <path d="M-18 2q18 5 35 0" fill="none" stroke="#ffd296" stroke-width="1.8"/>
    <path d="M-17-6q1-8 7-10" fill="none" stroke="#fff1ce" stroke-width="3.7"/>
    <path d="M0-23v-6" stroke-width="3"/><ellipse cy="-29" rx="5.6" ry="2.8" fill="#ffc76d" stroke-width="1.5"/>
  </g>
  <g class="bell-rays" fill="none" stroke="#ffc170"><path d="m-26-24-8-5m60 5 8-5M0-40v-6"/></g>
</g>`;

const bin = `<g transform="translate(877 410)" class="airlock">
  <title>Dead-Letter Airlock Bin</title>
  <ellipse cy="92" rx="48" ry="9" fill="#192237" stroke="none" opacity=".35"/>
  <path d="M-42 9H43l-8 78q-1 6-7 6H-23q-6 0-7-7Z" fill="#dbe5ed"/>
  <path d="M25 14h17l-7 73q-1 6-7 6H17Z" fill="#a5b2c7" stroke="none"/>
  <path d="M-42 13q-4 0-3-7l10-17q2-4 7-4h54q6 0 9 5L47 8q1 7-6 7Z" fill="#f2f7fa"/>
  <path d="m-30-10-10 15h79L29-10Z" fill="#253146"/>
  <path d="m-26-7-8 10h65l-6-10Z" fill="#4a5870" stroke="none"/>
  <path d="M-36 24h71" stroke="#bacbda" stroke-width="2"/>
  <path d="M-1 57q3-6-4-10-5-8 0-12 8-5 12 3 3 5-2 12l9-5Q9 62-13 72l7-10-5 1Z" fill="#ff885d" stroke-width="1.8"/>
  <path d="m-12 70 14-15 12-10Q8 62-12 70Z" fill="#fff5ec" stroke-width="1.5"/>
  <g class="dead-pile">
    ${[[-18,-9,-14], [6,-13,15], [-5,-20,-19], [14,-23,28], [-20,-28,-30], [0,-33,9], [19,91,-18], [-35,86,21]].map(([x, y, angle]) =>
      `<use href="#crumpled-letter" transform="translate(${x} ${y}) rotate(${angle})" visibility="hidden"/>`).join('')}
  </g>
  <g class="moths" stroke="none">
    ${[[-27,-44], [31,-38], [16,-69], [-19,-73]].map(([x, y], i) =>
      `<g transform="translate(${x} ${y})"><g class="moth" style="--moth-delay:${i * -.66}s"><path d="M0 0q-14 3-10-8 6-5 10 8 5-14 10-8 3 11-10 8Z" fill="#81ffff"/><ellipse cy="1" rx="2" ry="4" fill="#ffda79"/></g></g>`).join('')}
  </g>
</g>`;
const goose = `<g class="goose-art"><g transform="translate(-105 379)"><g class="goose-waddle">
  <path class="goose-feet" d="m-9 20-5 11 8 1m11-12 2 13 8-1" fill="none" stroke="#ed974f" stroke-width="4"/>
  <path d="M-36 0q23 3 40-6 7-4 7-20l24 2Q42 3 23 18-12 38-36 0Z" fill="#f6fcff"/>
  <path d="M-30 3q18-1 32-6-4 21-26 15 5-2 6-5Z" fill="#d4e5f4"/>
  <g transform="translate(22 20)">${helmet(-63,29)}</g>
  <path d="M10-20q12 6 26-1l-2 7q-14 6-24-1Z" fill="#ff6c37"/>
  <path d="M13-25q-3-7-4-16-3-16 11-19 9-3 14 4l5 10-3 20q-14 6-23 1Z" fill="#f5fbff"/>
  <path d="M24-48l10 4m-5-1 .2 3" fill="none"/>
  <path d="M37-46q14 1 14 7l-14 2Z" fill="#ff9c4f"/>
  <use href="#mail-letter" transform="translate(39 -38) rotate(-9) scale(.52)"/>
</g>
  <g transform="translate(14 -78)"><text class="comic-lettering goose-honk" text-anchor="middle">HONK!</text></g>
  <g transform="translate(51 -64)"><text class="comic-lettering goose-honk-small" text-anchor="middle">honk!</text></g>
</g></g>`;

export function sceneMarkup() {
  return `<svg xmlns="http://www.w3.org/2000/svg" class="office-scene" viewBox="16 66 928 562" aria-label="Orbital counter, four mail stations and customer docking pads" stroke="#141926" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">
    <defs>
      <linearGradient id="helmet-glass" x2=".25" y2="1"><stop stop-color="#96dcf4" stop-opacity=".46"/><stop offset="1" stop-color="#74bedf" stop-opacity=".13"/></linearGradient>
      <linearGradient id="jar-glass" x2="1" y2=".28"><stop stop-color="#87e7e9" stop-opacity=".86"/><stop offset=".49" stop-color="#c5fbfa" stop-opacity=".78"/><stop offset="1" stop-color="#59b9d1" stop-opacity=".94"/></linearGradient>
      <linearGradient id="bell-glaze" x2=".6" y2="1"><stop stop-color="#ffbf70"/><stop offset=".44" stop-color="#ff9a43"/><stop offset="1" stop-color="#e66532"/></linearGradient>
      <linearGradient id="holo" x2="0" y2="1"><stop stop-color="#63fbff" stop-opacity=".08"/><stop offset="1" stop-color="#38f3e8" stop-opacity=".61"/></linearGradient>
      <linearGradient id="rocket-trail" gradientUnits="userSpaceOnUse" x1="678" x2="716" y1="193" y2="290"><stop stop-color="#d8e7ff" stop-opacity=".66"/><stop offset="1" stop-color="#c3d7ff" stop-opacity="0"/></linearGradient>
      <linearGradient id="meteor-cyan" x2="1" y2="0"><stop stop-color="#a7fbff"/><stop offset="1" stop-color="#41c9ee" stop-opacity="0"/></linearGradient>
      <linearGradient id="meteor-gold" x2="1" y2="0"><stop stop-color="#ffe2a1"/><stop offset="1" stop-color="#ffbe67" stop-opacity="0"/></linearGradient>
      <clipPath id="window-clip"><path d="${windowGlass}"/></clipPath>
      <clipPath id="behind-counter"><path d="M0 0h960v338H726v8c-5 12-143 16-246 16s-241-4-246-16v-8H0Z"/></clipPath>
      ${mailArt}${customerArt}${astronautArt}${coin}
      <g id="crumpled-letter" stroke-width="1.5"><path d="m-11 0-4-10 6-5 8 3 8-2 7 11L4 5Z" fill="#ecf7ff"/><path d="m-8-12 8 12 7-10M0 0l11-2m-11 2-7 1" fill="none" stroke="#819db9"/></g>
      <g class="packet-template"><path d="M-32-3h14m-21 7h26" fill="none" stroke="#71f6fa" stroke-width="2"/><g transform="translate(-16 -10) scale(.69)"><use href="#mail-zap"/></g></g>
      <g class="coin-template"><use href="#star-coin"/></g>
      <g class="parcel-template"><use href="#crumpled-letter"/></g>
    </defs>

    <image class="stage-backdrop" href="${stageBackdropUrl}" width="960" height="640" preserveAspectRatio="xMidYMid slice"/>
    <g clip-path="url(#window-clip)">
      <path d="M146 322 351 93h21L165 322Zm87 1L447 93h30L259 323Z" fill="#c6d9fc" opacity=".10" stroke="none"/>
      <g stroke="none">${stars}</g>
      ${rocket}
      <g class="meteors" fill="none" stroke-width="3.1">${meteors}</g>
      ${shuttle}
    </g>

    <g class="clerk-crowd" clip-path="url(#behind-counter)">
      <g class="extra-clerk" transform="translate(392 300) scale(.53)"><use href="#postmanaut-body"/><use href="#postmanaut-helmet"/></g>
      <g class="extra-clerk" transform="translate(560 300) scale(.53)"><use href="#postmanaut-body"/><use href="#postmanaut-helmet"/></g>
      <g class="extra-clerk" transform="translate(628 305) scale(.47)"><use href="#postmanaut-body"/><use href="#postmanaut-helmet"/></g>
    </g>
    <g class="clerk-cabin" clip-path="url(#behind-counter)">
      <g transform="translate(473 267)">
        <g class="clerk-person">
          <g class="clerk-float"><use href="#postmanaut-body"/><use href="#postmanaut-helmet"/></g>
        </g>
      </g>
    </g>
    <g class="clerk-desk" transform="translate(473 267)">
      <path d="M-23 108h48l12 24h-70Z" fill="#90a5bb" opacity=".37" stroke="none"/>
      <path d="M-22 104h47l9 23h-66Z" fill="#fff" stroke-width="2"/>
      <path d="M9 115h16l2 5H10Z" stroke="none" fill="#ff6c37"/>
      <path d="m-20 116 15 0m-17 4h13" stroke="#a9b8cb" stroke-width="1.35"/>
      <g class="clerk-working"><use href="#postmanaut-hands"/></g>
      <g class="clerk-wave">
        <path d="M47 88q16 4 25-16l12 11Q75 108 54 105Z" fill="#fff"/>
        <path d="M70 77q-8-9-5-15 4-4 9 2l1-15q2-9 7-4l1 14 8-10q4-1 5 4l-3 16q-4 17-13 18Z" fill="#fff"/>
        <path d="m101 51 9-5m-7 14 9 1" stroke="#ffdaaa" fill="none"/>
      </g>
    </g>
    ${stationSlots.map(stationMarkup).join('')}${bell}${bin}${jar}
    ${docks.map(dockMarkup).join('')}${goose}
    <rect class="power-shade" width="960" height="640" fill="#0c1222" opacity=".43" stroke="none" pointer-events="none"/>
    <g class="clerk-sweat" transform="translate(525 251)" pointer-events="none"><path d="M0-12Q13 1 6 6T-3 2Q-4-1 0-12Z" fill="#78eaff" stroke-width="1.5"/></g>
    <g class="clerk-line" visibility="hidden" transform="translate(473 199)"><title></title><g class="speech-bubble"><path d="M-91-48H94q12 0 12 12v23q0 12-12 12H20L6 10 3-1h-94q-12 0-12-12v-23q0-12 12-12Z" fill="#fff"/><text text-anchor="middle" y="-31"></text><text text-anchor="middle" y="-13"></text></g></g>
    <g class="flight-layer" pointer-events="none" aria-hidden="true"></g>
  </svg>`;
}

const setText = (root: Element, selector: string, value: string) => {
  const node = root.querySelector(selector)!;
  if (node.textContent !== value) node.textContent = value;
};

const archetypes: Record<string, string> = {
  alien: 'alien', robot: 'robot', dog: 'dog', explorer: 'explorer',
  glasses: 'alien', beret: 'robot', headphones: 'dog', cap: 'explorer',
};
const customerArchetype = (customer: Customer) =>
  customer.name === 'Cooper' ? 'dog' : archetypes[customer.accessory] ?? 'alien';
const preferredDocks = ['alien', 'robot', 'dog', 'explorer'];

function paintCustomer(slot: SVGGElement, customer?: Customer) {
  const visitor = slot.querySelector('.visitor-slot')!;
  const character = slot.querySelector<SVGGElement>('.visitor')!;
  visitor.setAttribute('visibility', customer ? 'visible' : 'hidden');
  if (!customer) {
    setText(slot, 'title', 'Empty docking pad');
    delete slot.dataset.customer;
    return;
  }
  const archetype = customerArchetype(customer);
  setText(slot, 'title', `${customer.name ?? customer.id} · ${customer.itemName} · ${customer.patienceSeconds}s patience`);
  slot.dataset.customer = customer.id;
  character.dataset.mood = customer.mood;
  character.querySelector('use')!.setAttribute('href', `#visitor-${archetype}`);
  visitor.querySelector('.visitor-mail')!.setAttribute('href', `#${mailSymbol(customer.item)}`);
  const ratio = Math.min(1, Math.max(0, customer.patienceSeconds / customer.maxPatienceSeconds));
  const bar = visitor.querySelector('.visitor-patience')!;
  bar.setAttribute('width', String(60 * ratio));
  bar.setAttribute('fill', ratio > .5 ? '#19b9ac' : ratio > .22 ? '#e5a331' : '#f04438');
}

function stationTime(station?: Station) {
  if (!station || station.status === 'idle') return 'Idle';
  if (station.status !== 'processing') return station.status.toUpperCase();
  const seconds = station.remainingSeconds;
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

export function sceneEffects(svg: SVGSVGElement) {
  const active = new Map<Element, Map<string, number>>();
  const temporary = new Map<Element, number>();
  const flights = new Map<Animation, Element>();
  const layer = svg.querySelector('.flight-layer')!;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  function removeAfter(element: Element, className: string, duration: number) {
    element.classList.add(className);
    const timer = window.setTimeout(() => {
      temporary.delete(element);
      element.remove();
    }, duration);
    temporary.set(element, timer);
  }

  function lettering(label: string, color: string) {
    const node = document.createElementNS(svg.namespaceURI, 'text');
    node.classList.add('comic-lettering');
    node.setAttribute('text-anchor', 'middle');
    node.setAttribute('fill', color);
    node.textContent = label;
    return node;
  }

  function reset() {
    for (const [node, timers] of active) {
      for (const [name, timer] of timers) {
        clearTimeout(timer);
        node.classList.remove(name);
      }
    }
    for (const [node, timer] of temporary) { clearTimeout(timer); node.remove(); }
    for (const [flight, node] of flights) { flight.cancel(); node.remove(); }
    active.clear();
    temporary.clear();
    flights.clear();
    delete svg.dataset.painted;
    delete svg.dataset.clerks;
    svg.classList.remove('is-open');
    for (const slot of svg.querySelectorAll<SVGGElement>('.customer-slot')) delete slot.dataset.customer;
  }

  return {
    replay(element: Element, className: string, duration: number) {
      const timers = active.get(element) ?? new Map<string, number>();
      clearTimeout(timers.get(className));
      element.classList.remove(className);
      element.getBoundingClientRect();
      element.classList.add(className);
      timers.set(className, window.setTimeout(() => {
        element.classList.remove(className);
        timers.delete(className);
        if (!timers.size) active.delete(element);
      }, duration));
      active.set(element, timers);
    },
    removeAfter,
    pop(label: string, [x, y]: number[], color = '#ffb57d', delay = 0) {
      const position = document.createElementNS(svg.namespaceURI, 'g');
      if (label === '!') {
        const previous = layer.querySelector('.wake-callout');
        if (previous) {
          clearTimeout(temporary.get(previous));
          temporary.delete(previous);
          previous.remove();
        }
        position.classList.add('wake-callout');
      }
      position.setAttribute('transform', `translate(${x} ${y})`);
      const node = lettering(label, color);
      node.setAttribute('style', `--pop-delay: ${reducedMotion.matches ? 0 : delay}ms`);
      position.append(node);
      layer.append(position);
      removeAfter(position, 'comic-pop', 1180 + delay);
    },
    fly(kind: 'packet' | 'coin' | 'parcel', start: number[], end: number[], {
      delay = 0, label, land,
    }: { delay?: number; label?: string; land?: () => void } = {}) {
      if (reducedMotion.matches) { land?.(); return; }
      const shot = svg.querySelector(`.${kind}-template`)!.cloneNode(true) as SVGGElement;
      shot.dataset.flight = kind;
      shot.setAttribute('visibility', 'hidden');
      if (label) {
        const node = lettering(label, '#ffe079');
        node.setAttribute('y', '-17');
        shot.append(node);
      }
      layer.append(shot);
      const flight = shot.animate(Array.from({ length: 11 }, (_, i) => {
        const t = i / 10;
        const x = start[0] + (end[0] - start[0]) * t;
        const y = start[1] + (end[1] - start[1]) * t - 340 * t * (1 - t);
        return { visibility: 'visible', transform: `translate(${x}px, ${y}px) rotate(${-16 + 28 * t}deg)` };
      }), { duration: 630, easing: 'ease-in-out', delay });
      flights.set(flight, shot);
      flight.onfinish = () => {
        shot.remove();
        flights.delete(flight);
        land?.();
      };
    },
    reset,
    dispose: reset,
  };
}

export function paintScene(
  svg: SVGSVGElement, state: OfficeSnapshot | undefined, recent: OfficeEvent[] = [], pushed: OfficeEvent[] = [],
  effects?: ReturnType<typeof sceneEffects>,
) {
  const slots = [...svg.querySelectorAll<SVGGElement>('.customer-slot')];
  const waiting = new Map(state?.customers.map(customer => [customer.id, customer]));
  const retained = slots.map(slot => {
    const customer = waiting.get(slot.dataset.customer ?? '');
    if (customer) waiting.delete(customer.id);
    return customer;
  });
  const knownDocks = new Map(slots.map((slot, index) => [slot.dataset.customer, index]));
  const animate = (selector: string, className: string, duration: number) =>
    effects?.replay(svg.querySelector(selector)!, className, duration);
  const pop = (label: string, position: number[], color?: string, delay?: number) =>
    effects?.pop(label, position, color, delay);

  if (state?.open && !svg.classList.contains('is-open')) pop('OPEN!', [473, 185], '#9af9ec');
  if (state?.open && state.clerks > 1 && Number(svg.dataset.clerks ?? 0) <= 1) {
    pop('TOO MANY CLERKS!', [467, 182], '#ffd597', 330);
  }
  svg.dataset.clerks = String(Math.min(state?.clerks ?? 0, 4));
  svg.classList.toggle('is-open', Boolean(state?.open));
  svg.classList.toggle('is-raining', Boolean(state?.rain));
  svg.classList.toggle('is-flickering', Boolean(state?.flicker));
  svg.classList.toggle('has-moths', Boolean(state?.moths));

  svg.querySelectorAll<SVGGElement>('.station').forEach((group, i) => {
    const station = state?.stations.find(item => item.id === stationSlots[i].id);
    const item = state?.menu.find(item => item.id === station?.item);
    const time = stationTime(station);
    group.dataset.status = station?.status ?? 'idle';
    setText(group, '.station-time', time);
    group.querySelector('.station-mail')!.setAttribute('href', `#${mailSymbol(item?.id)}`);
    const jamClock = station?.status === 'ready' && station.jamRemainingSeconds !== null
      ? ` · Jams in ${station.jamRemainingSeconds}s` : '';
    const hint = station?.status === 'processing' ? ' · Click to finish timer · fires sorting.timer'
      : station?.status === 'ready' ? ' · Click to jam timer · fires sorting.timer' : '';
    setText(group, 'title', `${stationSlots[i].label} · ${time}${item ? ` · ${item.name}` : ''}${jamClock}${hint}`);
    let progress = 0;
    if (station?.status === 'processing' && item) progress = 1 - station.remainingSeconds / item.process_s;
    if (station?.status === 'ready') progress = item?.jam_s ? (station.jamRemainingSeconds ?? 0) / item.jam_s : 1;
    if (station?.status === 'jammed') progress = 1;
    group.querySelector('.station-progress')!.setAttribute('width', String(46 * Math.max(0, Math.min(1, progress))));
  });

  for (const event of recent) {
    if (!effects || event.name !== 'postoffice.customer' || !['left', 'dispatched'].includes(String(event.data.kind))) continue;
    const customer = event.data.customer as Customer | undefined;
    const previousDock = knownDocks.get(String(event.data.customer_id));
    const dock = previousDock ?? (customer ? preferredDocks.indexOf(customerArchetype(customer)) : undefined);
    if (dock === undefined) continue;
    knownDocks.set(String(event.data.customer_id), dock);
    const character = slots[dock].querySelector('.visitor')!.cloneNode(true) as SVGGElement;
    if (customer) character.querySelector('use')!.setAttribute('href', `#visitor-${customerArchetype(customer)}`);
    character.classList.add('departing-visitor');
    const dispatched = event.data.kind === 'dispatched';
    character.dataset.mood = dispatched ? 'happy' : 'grumbling';
    character.setAttribute('aria-hidden', 'true');
    slots[dock].append(character);
    effects.removeAfter(character, dispatched ? 'happy-exit' : 'grumpy-exit', 680);
  }

  for (const customer of waiting.values()) {
    const index = preferredDocks.indexOf(customerArchetype(customer));
    if (retained[index]) continue;
    retained[index] = customer;
    waiting.delete(customer.id);
  }
  slots.forEach((slot, i) => {
    const customer = retained[i] ?? waiting.values().next().value;
    if (customer) waiting.delete(customer.id);
    const arrived = customer && slot.dataset.customer !== customer.id && Boolean(svg.dataset.painted);
    paintCustomer(slot, customer);
    if (customer) knownDocks.set(customer.id, i);
    if (arrived) effects?.replay(slot, 'arriving', 440);
  });
  if (state) svg.dataset.painted = 'true';

  const customerX = (event: OfficeEvent) => {
    const customer = event.data.customer as Customer | undefined;
    const dock = knownDocks.get(String(event.data.customer_id))
      ?? (customer ? preferredDocks.indexOf(customerArchetype(customer)) : -1);
    return docks[dock] ?? 353;
  };
  for (const event of [...recent].reverse()) {
    const kind = event.data.kind;
    if (event.name === 'street.happening') {
      switch (kind) {
        case 'goose': animate('.goose-art', 'in-motion', 2600); break;
        case 'rush':
          animate('.shuttle-art', 'in-motion', 2400);
          pop('BEEP BEEP!', [343, 153], '#a6f5ff', 710);
          break;
        case 'knock':
          animate('.scene-bell', 'in-motion', 600);
          pop(event.data.open ? 'DING!' : 'KNOCK KNOCK', [177, 308]);
          break;
        case 'flicker':
          animate('.power-shade', 'in-motion', 2800);
          pop('BZZT!', [480, 128], '#ffdf87');
          break;
        case 'moths': pop('BZZZ!', [877, 337], '#a6f5ff'); break;
        case 'fresh_shift': pop('FRESH SHIFT!', [473, 172], '#a6f5ff'); break;
      }
    } else if (event.name === 'sorting.timer') {
      const station = stationSlots.find(slot => slot.id === event.data.station);
      if (!station) continue;
      const mark = [station.x, station.y + station.pillY - 13];
      switch (kind) {
        case 'processing':
          animate('.clerk-person', 'clerk-hop', 480);
          pop(station.id === 'scale' ? 'SCAN!' : station.id === 'chute' ? 'LAUNCH!' : 'STAMP!', mark);
          break;
        case 'ready':
          animate('.scene-bell', 'in-motion', 600);
          pop('DING!', [station.x - 30, mark[1] - 33], '#a6f5ff');
          break;
        case 'jammed': pop('OH NO!', [station.x - 30, mark[1] - 33], '#ff967b'); break;
        case 'cleared':
          animate('.clerk-person', 'clerk-hop', 480);
          pop('WHOOSH!', mark, '#a6f5ff');
          effects?.fly('parcel', [station.x, station.y + station.itemY], airlockMouth, {
            land: () => pop('CLINK!', [875, 379], '#ffe079'),
          });
          break;
      }
    } else if (kind === 'left' || kind === 'grumbling') {
      pop('HMPH.', [customerX(event), 425], '#ff967b');
    } else if (kind === 'dispatched') {
      const x = customerX(event);
      animate('.clerk-person', 'clerk-hop', 480);
      pop(String(event.data.station).startsWith('press') ? 'STAMPED!' : 'SENT!', [x, 425], '#a6f5ff');
      effects?.fly('coin', [x, 501], jarMouth, {
        label: `+${event.data.tip}`,
        land: () => animate('.jar-art', 'coin-drop', 650),
      });
    } else if (kind === 'said') {
      animate('.clerk-person', 'clerk-hop', 480);
      animate('.speech-bubble', 'speech-pop', 420);
    }
  }

  pushed.slice(0, 12).reverse().forEach((event, index) => {
    const station = stationSlots.find(slot => slot.id === event.data.station);
    const start = event.name === 'street.happening' ? [806, 165]
      : station ? [station.x, station.y + station.pillY] : [customerX(event), 472];
    effects?.fly('packet', start, helmetSide, {
      delay: index * 75,
      land: () => {
        animate('.clerk-person', 'clerk-wake', 420);
        pop('!', [helmetSide[0] + 8, helmetSide[1] - 10], '#ffcb82');
      },
    });
  });

  const coins = state?.score.coins ?? 0;
  svg.querySelector('.jar-floating-coin')!.setAttribute('visibility', coins ? 'visible' : 'hidden');
  svg.querySelectorAll('.jar-coins use').forEach((element, index) => {
    element.setAttribute('visibility', index < coins ? 'visible' : 'hidden');
  });
  svg.querySelectorAll('.dead-pile use').forEach((element, index) => {
    element.setAttribute('visibility', index < (state?.pile ?? 0) ? 'visible' : 'hidden');
  });

  const heard = state?.heard[0];
  const roomTime = state ? state.expiresAt - state.remainingMs : 0;
  const showSpeech = Boolean(heard && roomTime - heard.time < 7500);
  const speech = svg.querySelector('.clerk-line')!;
  speech.setAttribute('visibility', showSpeech ? 'visible' : 'hidden');
  svg.classList.toggle('is-speaking', showSpeech);
  if (heard && showSpeech) {
    const letters = Array.from(heard.text);
    const limit = 24;
    const breakAt = letters.slice(0, limit + 1).lastIndexOf(' ');
    const split = letters.length > limit && breakAt > 0 ? breakAt : limit;
    const tail = Array.from(letters.slice(split).join('').trimStart());
    setText(speech, 'title', heard.text);
    setText(speech, 'text:nth-of-type(1)', letters.slice(0, split).join(''));
    setText(speech, 'text:nth-of-type(2)', tail.length > limit ? `${tail.slice(0, limit - 1).join('')}…` : tail.join(''));
  }
}
