/*
 * Generated illustrations used as stand-ins for photographs until AAS supplies consented images.
 * Plain shapes only, in the Blueprint palette. Each returns a complete <svg> string.
 */
export type Scene = 'sunrise' | 'classroom' | 'bridge' | 'books' | 'tree' | 'portrait' | 'map' | 'together';

const NAVY = '#14243A';
const IVORY = '#F4EFE5';
const SAFFRON = '#E99A36';
const EARTH = '#567A62';
const SOFT = '#FBF8F2';

const figure = (x: number, y: number, s: number, c: string) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><circle cx="0" cy="-70" r="18" fill="${c}"/><rect x="-22" y="-48" width="44" height="58" rx="18" fill="${c}"/></g>`;

const scenes: Record<Scene, string> = {
  sunrise: `<rect width="1600" height="900" fill="${SAFFRON}" opacity="0.35"/><rect y="520" width="1600" height="380" fill="${NAVY}"/><circle cx="1100" cy="430" r="190" fill="${SAFFRON}"/><path d="M0 560 Q400 430 800 560 T1600 540 V900 H0Z" fill="${EARTH}" opacity="0.85"/><path d="M0 640 Q500 520 980 650 T1600 640 V900 H0Z" fill="${NAVY}" opacity="0.6"/>`,
  classroom: `<rect width="1600" height="900" fill="${SOFT}"/><rect y="640" width="1600" height="260" fill="${EARTH}" opacity="0.25"/><path d="M180 260 L800 120 L1420 260 V300 H180Z" fill="${EARTH}"/><path d="M180 300 Q240 330 300 300 T420 300 T540 300 T660 300 T780 300 T900 300 T1020 300 T1140 300 T1260 300 T1380 300 T1420 300" fill="${EARTH}" opacity="0.6"/><rect x="330" y="330" width="940" height="200" rx="10" fill="${NAVY}" opacity="0.92"/><rect x="380" y="380" width="200" height="14" rx="6" fill="${IVORY}" opacity="0.8"/>${figure(520, 680, 1.2, NAVY)}${figure(760, 680, 1.2, SAFFRON)}${figure(1000, 680, 1.2, NAVY)}`,
  bridge: `<rect width="1600" height="900" fill="${SAFFRON}" opacity="0.25"/><rect y="560" width="1600" height="340" fill="${NAVY}" opacity="0.9"/><path d="M0 600 Q800 540 1600 600" stroke="${EARTH}" stroke-width="14" fill="none"/><path d="M200 600 Q280 450 360 600 M440 600 Q520 450 600 600 M680 600 Q760 450 840 600 M920 600 Q1000 450 1080 600 M1160 600 Q1240 450 1320 600" stroke="${NAVY}" stroke-width="22" fill="none"/><path d="M0 700 Q200 690 400 710 T800 700 T1200 712 T1600 700 V900 H0Z" fill="${EARTH}" opacity="0.5"/>`,
  books: `<rect width="1600" height="900" fill="${EARTH}" opacity="0.18"/><rect x="520" y="560" width="560" height="60" rx="8" fill="${NAVY}"/><rect x="560" y="500" width="480" height="60" rx="8" fill="${SAFFRON}"/><rect x="600" y="440" width="400" height="60" rx="8" fill="${EARTH}"/><path d="M800 300 Q700 260 600 300 V420 Q700 380 800 420 Q900 380 1000 420 V300 Q900 260 800 300Z" fill="${SOFT}" stroke="${NAVY}" stroke-width="6"/>`,
  tree: `<rect width="1600" height="900" fill="${SOFT}"/><rect y="700" width="1600" height="200" fill="${EARTH}" opacity="0.3"/><rect x="770" y="420" width="60" height="300" fill="${NAVY}"/><circle cx="800" cy="360" r="170" fill="${EARTH}"/><circle cx="700" cy="430" r="110" fill="${EARTH}" opacity="0.85"/><circle cx="900" cy="430" r="110" fill="${SAFFRON}" opacity="0.8"/>`,
  portrait: `<rect width="400" height="400" fill="${NAVY}"/><circle cx="200" cy="160" r="70" fill="${SAFFRON}"/><path d="M60 400 Q60 250 200 250 Q340 250 340 400Z" fill="${SAFFRON}"/>`,
  map: `<rect width="800" height="600" fill="${SOFT}"/><g stroke="${NAVY}" stroke-opacity="0.12" stroke-width="2">${Array.from({ length: 9 }, (_, i) => `<line x1="${i * 100}" y1="0" x2="${i * 100}" y2="600"/>`).join('')}${Array.from({ length: 7 }, (_, i) => `<line x1="0" y1="${i * 100}" x2="800" y2="${i * 100}"/>`).join('')}</g><path d="M120 120 Q300 60 470 130 T700 260 Q640 420 480 470 T180 420 Q90 300 120 120Z" fill="${EARTH}" opacity="0.25"/><path d="M300 180 Q400 150 470 230 Q430 330 330 330 Q260 260 300 180Z" fill="${SAFFRON}" opacity="0.35"/>`,
  together: `<rect width="800" height="600" fill="${SAFFRON}" opacity="0.2"/><circle cx="330" cy="300" r="120" fill="${NAVY}" opacity="0.9"/><circle cx="470" cy="300" r="120" fill="${EARTH}" opacity="0.85"/><circle cx="400" cy="200" r="60" fill="${SAFFRON}" opacity="0.85"/>`,
};

/** Returns an accessible-hidden SVG illustration for a scene. Pass a label only when it carries meaning. */
export function scene(name: Scene, label?: string): string {
  const role = label ? `role="img" aria-label="${label.replace(/"/g, '&quot;')}"` : 'aria-hidden="true" focusable="false"';
  const vb = name === 'portrait' ? '0 0 400 400' : name === 'map' || name === 'together' ? '0 0 800 600' : '0 0 1600 900';
  return `<svg class="art art--${name}" viewBox="${vb}" preserveAspectRatio="xMidYMid slice" ${role}>${scenes[name]}</svg>`;
}
