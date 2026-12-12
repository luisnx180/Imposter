// Original artwork for IMPOSTER, drawn as inline SVG so it stays sharp and needs no image files.
const ART = (() => {
  const svg = (box, body, label) => `<svg viewBox="${box}" role="img" aria-label="${label}">${body}</svg>`;

  // A two-tone mask: one half honest, one half not.
  const mask = svg('0 0 100 100', `
    <path d="M50 8C28 8 14 16 14 16s-2 30 6 48c7 16 19 27 30 28z" fill="#f4e9ea"/>
    <path d="M50 8c22 0 36 8 36 8s2 30-6 48c-7 16-19 27-30 28z" fill="#e3213a"/>
    <path d="M23 40q10-9 20 2q-11 7-20-2z" fill="#140b0f"/>
    <path d="M77 36q-9-2-20 8q13 6 20-8z" fill="#140b0f"/>
    <path d="M34 68q16 8 34-6q-6 18-18 18q-10 0-16-12z" fill="#140b0f"/>`, 'IMPOSTER');

  const hood = (x, y, s, body, eye) => `<g transform="translate(${x} ${y}) scale(${s})">
    <path d="M-34 46C-34 12-22-38 0-38S34 12 34 46Z" fill="${body}"/>
    <ellipse cx="0" cy="-8" rx="17" ry="20" fill="#0a0709"/>
    <circle cx="-7" cy="-9" r="3" fill="${eye}"/><circle cx="7" cy="-9" r="3" fill="${eye}"/></g>`;

  // Five suspects around a table. One of them is not like the others.
  const table = svg('0 0 320 190', `
    <ellipse cx="160" cy="150" rx="150" ry="34" fill="#e3213a" opacity=".13"/>
    ${hood(52, 98, 1, '#3a2b33', '#e9dde0')}${hood(268, 98, 1, '#3a2b33', '#e9dde0')}
    ${hood(108, 78, 1.1, '#4a3540', '#e9dde0')}${hood(212, 78, 1.1, '#4a3540', '#e9dde0')}
    ${hood(160, 96, 1.45, '#a3152b', '#ffdf7e')}
    <ellipse cx="160" cy="158" rx="138" ry="24" fill="#1d1219" stroke="#6e2432" stroke-width="3"/>
    <path d="M146 150l28-5 4 14-28 5z" fill="#f4e9ea"/><circle cx="162" cy="155" r="4" fill="#e3213a"/>`, 'المشتبه فيهم');

  const imposter = svg('0 0 200 180', `
    <circle cx="100" cy="90" r="78" fill="#e3213a" opacity=".16"/>
    <path d="M30 176c0-40 18-60 30-68C56 60 70 18 100 18s44 42 40 90c12 8 30 28 30 68z" fill="#8f1226"/>
    <path d="M100 34c-22 0-32 24-30 52s16 40 30 40 28-12 30-40-8-52-30-52z" fill="#0d080b"/>
    <path d="M74 76q13-7 23 5q-14 8-23-5z" fill="#ffdf7e"/><path d="M126 76q-13-7-23 5q14 8 23-5z" fill="#ffdf7e"/>
    <path d="M84 104q17 12 34-2" stroke="#e3213a" stroke-width="4" fill="none" stroke-linecap="round"/>
    <path d="M62 112l38 34 38-34-12 62H74z" fill="#5c0b18"/>`, 'المحتال');

  // The word holders: an eye under a magnifying glass.
  const detective = svg('0 0 200 180', `
    <circle cx="100" cy="90" r="78" fill="#7fd8c4" opacity=".12"/>
    <path d="M124 114l38 40" stroke="#c99b55" stroke-width="16" stroke-linecap="round"/>
    <circle cx="90" cy="80" r="54" fill="#10201f" stroke="#e8d3a6" stroke-width="9"/>
    <path d="M52 80q38-38 76 0q-38 38-76 0z" fill="#f4f1ea"/>
    <circle cx="90" cy="80" r="17" fill="#2f9f8c"/><circle cx="90" cy="80" r="7" fill="#08100f"/><circle cx="96" cy="74" r="4" fill="#fff"/>
    <path d="M58 52q14-16 34-16" stroke="#fff" stroke-width="5" fill="none" opacity=".45" stroke-linecap="round"/>`, 'صاحب الكلمة');

  const speak = svg('0 0 200 140', `
    ${hood(70, 84, 1.25, '#a3152b', '#ffdf7e')}
    <path d="M112 30h70a10 10 0 0 1 10 10v36a10 10 0 0 1-10 10h-46l-22 18 6-18h-8a10 10 0 0 1-10-10V40a10 10 0 0 1 10-10z" fill="#f4e9ea"/>
    <circle cx="128" cy="58" r="6" fill="#8f1226"/><circle cx="148" cy="58" r="6" fill="#8f1226"/><circle cx="168" cy="58" r="6" fill="#8f1226"/>`, 'المحتال يتكلم');

  const ballot = svg('0 0 200 140', `
    <path d="M78 14l48 8-9 52-48-8z" fill="#f4e9ea"/><path d="M86 34l12 14M98 36L84 46" stroke="#e3213a" stroke-width="5" stroke-linecap="round"/>
    <path d="M36 66h128l-10 64H46z" fill="#3a1520" stroke="#a83246" stroke-width="3"/>
    <rect x="28" y="56" width="144" height="16" rx="6" fill="#59202e"/><rect x="66" y="61" width="68" height="6" rx="3" fill="#0a0709"/>`, 'التصويت');

  // A small hooded portrait whose colour follows the player's name.
  const avatar = name => {
    let h = 0; for (const ch of String(name)) h = (h * 31 + ch.codePointAt(0)) % 360;
    return `<i class="avatar"><svg viewBox="-36 -40 72 80" aria-hidden="true">${hood(0, -4, 0.95, `hsl(${h} 45% 45%)`, '#fff')}</svg></i>`;
  };
  return { mask, table, imposter, detective, speak, ballot, avatar };
})();
