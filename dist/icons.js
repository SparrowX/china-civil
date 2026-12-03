(() => {
const paths = {
map:'<path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16"/>',
book:'<path d="M3 4c3-1 6.5-.4 9 2 2.5-2.4 6-3 9-2v15c-3-1-6.5-.4-9 2-2.5-2.4-6-3-9-2zM12 6v15"/>',
search:'<circle cx="10.5" cy="10.5" r="6.6"/><path d="m16 16 5 5"/>',
info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.2"/>',
layers:'<path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
plus:'<path d="M5 12h14M12 5v14"/>',minus:'<path d="M5 12h14"/>',
fit:'<path d="M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5"/><circle cx="12" cy="12" r="2.7"/>',
legend:'<path d="m2.5 8 3-5 3 5zM12 6h9m-9 6h9m-9 6h9"/><circle cx="5.5" cy="13" r="1.8"/><path d="M3 19h5"/>',
up:'<path d="m6 15 6-6 6 6"/>',down:'<path d="m6 9 6 6 6-6"/>',
mountain:'<path d="M2 20 10 5l5 9 2-4 5 10zM7.5 10l2.5 2.5 2.4-2.4"/>',
contour:'<path d="M3 18c-3-6 2-7 4-11s6-6 8-2 8 3 6 9-15 10-18 4z"/><path d="M7 16c-2-3 2-4 3-7s4-2 5 0 4 2 2 5-8 5-10 2z"/>',
coins:'<ellipse cx="9" cy="6.5" rx="6" ry="2.5"/><path d="M3 6.5v4c0 1.4 2.7 2.5 6 2.5m-6-3v4c0 1.4 2.7 2.5 6 2.5M15 6.5V9"/><ellipse cx="15" cy="12.5" rx="6" ry="2.5"/><path d="M9 12.5v5c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-5"/>',
people:'<circle cx="9" cy="8" r="3"/><path d="M2 20v-2c0-5 14-5 14 0v2M15.5 5.5a3 3 0 0 1 0 5.7m1.5 3c2.5 0 5 1.7 5 4.8"/>',
folio:'<path d="M5 3h13l2 2v16H5zM8 8h9m-9 4h9m-9 4h5"/>',
collapse:'<rect x="3" y="4" width="18" height="16" rx="1.7"/><path d="M15 4v16m-7-11 3 3-3 3"/>',
hex:'<path d="m12 2 9 5v10l-9 5-9-5V7z"/>',
database:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v13c0 4 16 4 16 0V5M4 11c0 4 16 4 16 0"/>',
x:'<path d="m5 5 14 14m0-14L5 19"/>',chevron:'<path d="m9 5 7 7-7 7"/>',
pin:'<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z"/><circle cx="12" cy="10" r="2"/>',
pagoda:'<path d="m3 11 9-6 9 6-9-2zm-1 5 10-5 10 5-10-1zM6 16v4h12v-4M3 21h18M12 2v3"/>',
city:'<path d="M3 21h18M5 21V9h6v12m0-17h7v17M8 12v1m0 3v1m6-10v1m1 3v1m-1 3v1"/>',
campus:'<path d="M2 8 12 3l10 5-10 5zM6 10v6q6 5 12 0v-6m3-1v7"/>',
factory:'<path d="M2 21V11l6 3v-5l7 4 1-10h3l2 18zM7 17h1m3 0h1m4 0h1"/>',
spark:'<path d="m12 2 2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z"/>',
data:'<path d="M3 20V5m0 15h18M7 17v-4m5 4V7m5 10v-7"/>',
globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18m-9-9c-5 4-5 14 0 18 5-4 5-14 0-18z"/>',
leaf:'<path d="M3 20c-1-11 6-17 18-17-2 12-6 16-15 15m-3 3L16 8"/>',
compass:'<circle cx="12" cy="12" r="9"/><path d="m16 7-2 6-6 4 2-7z"/>',
link:'<path d="M12 4h8v8m0-8L9 15m0-9H4v14h14v-5"/>',
river:'<path d="M7 2c-8 7 14 8 8 15-2 2-5 2-6 5M12 2c-8 7 14 8 8 15-2 2-5 2-6 5"/>',
sword:'<path d="M4 19h16m-14-3L12 3l6 13"/>'
};
window.civIcon = (name,cls='') => '<svg aria-hidden="true" class="ico '+cls+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+(paths[name]||paths.pin)+'</svg>';
document.querySelectorAll('[data-icon]').forEach(el=>el.outerHTML=window.civIcon(el.dataset.icon));
})();
