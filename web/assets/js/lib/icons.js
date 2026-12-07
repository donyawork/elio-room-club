// Line icons for service categories: 24×24 grid, 1.5 stroke, round caps. Colour comes from CSS (currentColor).
// A category stores only the key; the admin panel picks one from ICONS.
const P = {
  brow: '<path d="M3.5 13.5c2.6-3.6 6-5.3 9.6-5.1 2.9.2 5.4 1.6 7.4 4"/><path d="M6.2 11.2l-.9-1.6M9 9.6l-.5-1.8M12 9l0-1.9M15 9.2l.5-1.8M17.8 10.3l.9-1.6"/><path d="M6 17.5c2-1.1 4-1.6 6-1.6s4 .5 6 1.6" opacity=".55"/>',
  lash: '<path d="M3 11c2.4 3.2 5.5 4.8 9 4.8s6.6-1.6 9-4.8"/><path d="M5.6 13.6l-1.4 2M8.6 15.2l-.8 2.2M12 15.8v2.4M15.4 15.2l.8 2.2M18.4 13.6l1.4 2"/>',
  serum: '<path d="M12 3.5c2.9 3.6 4.8 6.4 4.8 9a4.8 4.8 0 0 1-9.6 0c0-2.6 1.9-5.4 4.8-9z"/><path d="M10 13.3a2.2 2.2 0 0 0 2.2 2.1"/><path d="M19 4v3M17.5 5.5h3"/>',
  lashext: '<path d="M2.5 13c2.6-3.8 5.8-5.7 9.5-5.7s6.9 1.9 9.5 5.7c-2.6 3.8-5.8 5.7-9.5 5.7S5.1 16.8 2.5 13z"/><circle cx="12" cy="13" r="2.6"/><path d="M5.3 9.6L3.9 7.4M8.4 7.9l-.9-2.5M12 7.3V4.6M15.6 7.9l.9-2.5M18.7 9.6l1.4-2.2"/>',
  gift: '<rect x="4" y="10" width="16" height="10" rx="1.5"/><path d="M3 7.5h18V10H3z"/><path d="M12 7.5V20"/><path d="M12 7.5c-1.2-2.6-4.6-3.4-4.9-1.4-.2 1.4 2.4 1.4 4.9 1.4zM12 7.5c1.2-2.6 4.6-3.4 4.9-1.4.2 1.4-2.4 1.4-4.9 1.4z"/>',
  polish: '<path d="M9.5 3.5h5v5h-5z"/><path d="M8.3 8.5h7.4l1.3 3.2v6.8a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-6.8z"/><path d="M7 13.5h10" opacity=".55"/>',
  foot: '<path d="M10.6 21c-2.6 0-4.1-2-3.6-4.8.4-2.2 1.9-3.4 2-5.6.1-1.5-.6-2.6 0-3.6.7-1.1 2.6-1.2 4-.3 1.7 1.1 2.6 3.2 2.5 5.6-.1 2.4-1.1 3.6-1.1 5.3 0 2-1.3 3.4-3.8 3.4z"/><circle cx="9.4" cy="3.9" r="1.45"/><circle cx="12.5" cy="3.6" r="1.05"/><circle cx="15" cy="4.6" r=".95"/><circle cx="16.9" cy="6.3" r=".85"/><circle cx="18" cy="8.6" r=".75"/>',
  brush: '<path d="M14.5 4.5l5 5-7.8 7.8-5-5z"/><path d="M6.7 12.3l-1.6 1.6c-1.3 1.3-.8 3.6-1.8 5.6 2-1 4.3-.5 5.6-1.8l1.6-1.6"/><path d="M18 2.8v2.4M16.8 4h2.4" opacity=".7"/>',
  face: '<path d="M12 3.5c-3.9 0-6.5 3-6.5 7.4 0 4.6 3 9.1 6.5 9.1s6.5-4.5 6.5-9.1c0-4.4-2.6-7.4-6.5-7.4z"/><path d="M9.2 10.6h.01M14.8 10.6h.01" stroke-width="2.2"/><path d="M10 15c1.2.8 2.8.8 4 0"/><path d="M20.5 3.5v2.6M19.2 4.8h2.6" opacity=".7"/>',
  laser: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8"/><circle cx="12" cy="12" r="2.4"/>',
  sparkle: '<path d="M12 3.5l1.8 5.2 5.2 1.8-5.2 1.8L12 17.5l-1.8-5.2L5 10.5l5.2-1.8z"/><path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
  leaf: '<path d="M5 19c0-8 5-13.5 14.5-14.5C19 13.8 13.5 19 5 19z"/><path d="M5 19c3.5-4.2 6.8-7 10-8.6"/>',
  drop: '<path d="M12 3.5c3 3.8 5 6.7 5 9.4a5 5 0 0 1-10 0c0-2.7 2-5.6 5-9.4z"/>',
  scissors: '<circle cx="6.5" cy="17" r="2.5"/><circle cx="17.5" cy="17" r="2.5"/><path d="M8.3 15.2L18.5 4M15.7 15.2L5.5 4"/>',
};

export const ICONS = [
  ['brow', 'Kaş'], ['lash', 'Kirpik'], ['lashext', 'İpek kirpik'], ['serum', 'Serum / vitamin'], ['gift', 'Paket / hediye'],
  ['polish', 'Oje / el'], ['foot', 'Ayak'], ['brush', 'Nail art'], ['face', 'Cilt'], ['laser', 'Lazer'],
  ['sparkle', 'Parıltı'], ['leaf', 'Doğal bakım'], ['drop', 'Damla'], ['scissors', 'Saç'],
];

export function icon(key, size = 24) {
  const p = P[key] || P.sparkle;
  return `<svg class="svc-ico" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
}
