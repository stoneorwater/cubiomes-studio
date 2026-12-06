/** Block-scale silhouettes for transparent 24-unit map badges. */
export interface WaypointIconDef {
  id: string;
  zh: string;
  en: string;
  defaultColor: string;
  svg: string;
}

type Layer = readonly [fill: string, path: string];

function glyph(...layers: Layer[]): string {
  const paths = layers.map(([fill, d]) => `<path fill="${fill}" d="${d}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${paths}</svg>`;
}

const endCityShip = glyph(
  ['#694575', 'M2 2h20v20H2z'], ['#362e49', 'M4 5h16v14H4z'],
  ['#ce9bd5', 'M2 2h8v2H2zM11 2h7v2h-7zM19 2h3v6h-3zM2 11h2v6H2zM4 20h8v2H4zM14 20h6v2h-6z'],
  ['#8f91bb', 'M11 8L6 5l-2 8v6l4-2 3-5zM13 8l5-3 2 8v6l-4-2-3-5z'],
  ['#dceaff', 'M11 8L6 5l-1 5 3-2 3 3zM13 8l5-3 1 5-3-2-3 3z'],
  ['#b5c6ed', 'M9 9l-4 9 3-2 3-5zM15 9l4 9-3-2-3-5z'],
  ['#f7dfa9', 'M11 7h2v3h-2z']);

const iglooBasement = glyph(
  ['#85b3d0', 'M1 19v-6h2V9h3V6h3V4h6v2h3v3h3v4h2v6z'],
  ['#eefaff', 'M2 14h2v-4h3V7h3V5h4v2h3v2H9v2H6v3zM17 10h3v3h-3z'],
  ['#cde9f3', 'M1 16h7v2H1zM16 14h6v2h-6z'],
  ['#354a57', 'M7 22V12l3-3h4l3 3v10z'],
  ['#ad7042', 'M8 11h2v11H8zM14 11h2v11h-2z'],
  ['#ffe0a4', 'M8 10h2v2H8zM14 10h2v2h-2zM9 13h6v2H9zM9 17h6v2H9zM9 21h6v2H9z']);

const giantPortal = glyph(
  ['#8e76a8', 'M2 22V2h12v4H7v12h10V8h5v14z'],
  ['#383146', 'M3 3h4v5H3zM8 3h5v2H8zM3 10h3v6H3zM4 19h6v2H4zM12 19h5v2h-5zM18 9h3v5h-3zM18 16h3v4h-3z'],
  ['#d58cff', 'M7 18l1-7 3 2 2-7 2 4 3-7-1 11-3 4z'],
  ['#ffdeff', 'M10 18l2-5 1 2 3-5-2 8z'],
  ['#ffd675', 'M14 2h4v3h-4zM19 6h3v2h-3z']);

export const STRUCTURE_ICON_SVGS: Record<string, string> = {
  'minecraft:mineshaft': glyph(
    ['#a77048', 'M2 4h3v14H2zM19 4h3v14h-3zM2 21l4-4h3l-4 4zM15 21l3-4h3l-3 4z'],
    ['#e4b77b', 'M1 2h22v3H1zM3 5h5L5 8H3zM16 5h5v3h-2z'],
    ['#abbfcb', 'M1 19h22v2H1zM5 8h14l-2 8H7z'], ['#505e6b', 'M6 10h12l-2 5H8z'],
    ['#dcecf0', 'M5 8h14v2H5z'], ['#37414d', 'M7 16h4v3H7zM14 16h4v3h-4z'],
    ['#ffc977', 'M8 16h2v2H8zM15 16h2v2h-2z']),
  'minecraft:iron_vein': glyph(
    ['#525d6b', 'M2 8l6-5 6 1 6 3 3 8-5 6-9 1-7-5z'],
    ['#818797', 'M2 8l6-5 6 1-6 4-2 5zM15 6l5 1 2 5-5-2z'], ['#36434d', 'M3 15l6 3 8-2 5-4 1 3-5 6-9 1-7-5z'],
    ['#b68d79', 'M4 12l4-3 4 2-1 4-4 2-3-2zM12 7l4-2 3 2-1 4-4 1zM12 16l4-3 4 2-1 3-4 2z'],
    ['#fff0dd', 'M4 12l4-3 3 2-4 2zM12 7l4-2 2 2-4 2zM12 16l4-3 3 2-4 2z']),
  'minecraft:copper_vein': glyph(
    ['#986c65', 'M1 11l5-6 8-3 6 4 3 8-3 5-8 3-9-4z'],
    ['#624f51', 'M2 13l7 3 7-2 6-4 1 4-3 5-8 3-9-4z'],
    ['#f18b4a', 'M3 11l4-4 4 2-1 5-4 1zM11 7l4-3 4 2-2 4-4 1zM11 16l5-5 4 2-1 4-5 3z'],
    ['#ffd096', 'M3 11l4-4 3 2-5 3zM11 7l4-3 3 2-5 2zM11 16l5-5 3 2-6 4z'],
    ['#6fe2bf', 'M4 15h3v3H4zM8 13h3v2H8zM18 8h3v3h-3zM15 18h3v2h-3z']),
  'minecraft:end_gateway': glyph(
    ['#bc89eb', 'M11 0h2v24h-2zM1 11h22v2H1z'],
    ['#554764', 'M8 3h8v3h3v3h-4v6h4v3h-3v3H8v-3H5v-3h4V9H5V6h3z'],
    ['#a39ab3', 'M8 3h8v2H8zM5 6h6v2H5zM15 15h4v2h-4zM8 18h4v2H8z'],
    ['#241c41', 'M8 9h8v6H8z'], ['#f8edff', 'M12 7l1 4 4 1-4 1-1 4-1-4-4-1 4-1zM19 4h2v2h-2zM3 17h2v2H3z']),
  'minecraft:end_city:ship': endCityShip,
  'minecraft:end_city_ship': endCityShip,
  'minecraft:igloo:basement': iglooBasement,
  'minecraft:igloo_basement': iglooBasement,
  'minecraft:ruined_portal:giant': giantPortal,
  'minecraft:ruined_portal_nether:giant': giantPortal,
  'minecraft:village': glyph(
    ['#bd8449', 'M4 11h16v10H4z'], ['#f1c389', 'M6 12h12v8H6z'],
    ['#774534', 'M2 11l10-9 10 9v2h-5v-2H7v2H2z'],
    ['#ffc771', 'M2 10l10-9 10 9-2 1-8-7-8 7z'],
    ['#614332', 'M7 15h5v6H7zM14 14h4v4h-4z'], ['#ffdf65', 'M14 14h4v3h-4z']),
  'minecraft:ancient_city': glyph(
    ['#648795', 'M2 20V8h2V4h3v2h10V4h3v4h2v12h-5V10H7v10z'],
    ['#20434f', 'M3 10h3v8H3zM8 7h8v2H8zM18 10h3v8h-3z'],
    ['#71f5e2', 'M12 10l4 5-4 5-4-5z'], ['#147b83', 'M12 12l2 3-2 3z'],
    ['#a1d8cd', 'M2 20h6v2H2zM16 20h6v2h-6z']),
  'minecraft:trial_chambers': glyph(
    ['#d78a56', 'M3 6l8-4 9 4v12l-9 4-8-4z'],
    ['#659d87', 'M4 7l7 3 8-3v3l-8 3-7-3zM4 16l7 3 8-3v2l-8 3-7-3z'],
    ['#764f42', 'M7 9h10v9H7z'], ['#ffd887', 'M10 6h5l2 2v4l-3 2v4h-2v-2h-2v-2l-2-2V8z'],
    ['#804e3c', 'M11 9h3v2h-3z']),
  'minecraft:mansion': glyph(
    ['#8a6965', 'M2 11h20v10H2z'], ['#59464c', 'M4 12h16v8H4z'],
    ['#cac2be', 'M1 11l6-7 5 5 5-6 6 8-2 1-4-5-4 5H9L7 8l-4 5z'],
    ['#f8ca76', 'M5 14h3v3H5zM10 13h3v3h-3zM16 13h3v3h-3z'],
    ['#ad8780', 'M2 19h7v2H2zM15 19h7v2h-7z']),
  'minecraft:monument': glyph(
    ['#539f9a', 'M2 16h3v-5h4V8h6v3h4v5h3v5H2z'],
    ['#98d9c2', 'M2 16h5v-4h3v3H8v4H2zM15 12h3v4h4v3h-6v-4h-1z'],
    ['#285c68', 'M9 21v-4l3-2 3 2v4z'], ['#fff3b2', 'M8 3h2v4l1 1V2h2v6l1-1V3h2v5l-3 3v4h-2v-4L8 8z']),
  'minecraft:ocean_ruin': glyph(
    ['#769eb3', 'M2 18h2V9l4-5h7l5 5v4h-3v6h-3V10l-2-2h-2l-2 3v8H2z'],
    ['#b2d7d8', 'M5 8l3-4h5v3H9L7 9zM15 6l3 3-2 1-2-3z'],
    ['#447889', 'M4 13h4v2H4zM14 12h3v2h-3z'], ['#59d3a5', 'M19 19v-4l2-3v4l2-1-2 5z'],
    ['#6ac6e8', 'M1 20h7l2-1 4 1h8v2h-9l-3-1-2 1H1z']),
  'minecraft:stronghold': glyph(
    ['#9aa894', 'M3 4h18v16H3z'], ['#44564f', 'M5 6h14v12H5zM3 9h3v1H3zM17 4h1v3h-1zM8 18h1v2H8z'],
    ['#d6e59a', 'M2 12l5-5h10l5 5-5 5H7z'], ['#55be88', 'M8 8h8l3 4-3 4H8l-3-4z'],
    ['#224e50', 'M11 8h3v8h-3z'], ['#f9ffce', 'M9 9h2v2H9z']),
  'minecraft:swamp_hut': glyph(
    ['#ad85cf', 'M4 10h3l4-8 5 1-3 2 3 5h4v2H4z'],
    ['#56386f', 'M8 9l3-5 2 5z'], ['#fbd280', 'M10 9h5v2h-5z'],
    ['#91bcaa', 'M4 14h16v3l-3 4h-2v1h-2v-1H9v1H7v-2l-3-3z'],
    ['#65f5a5', 'M5 14h14v2H5zM17 11h2v2h-2z'], ['#37565c', 'M7 17h3v2H8z']),
  'minecraft:pillager_outpost': glyph(
    ['#ad8867', 'M5 9h3v10h8V9h3v12H5zM4 10h16v2H4z'],
    ['#a9b2bb', 'M2 8l3-5h14l3 5v2H2z'], ['#536473', 'M5 7l2-3h10l2 3z'],
    ['#d8d6be', 'M9 10h6v9l-3-2-3 2z'], ['#a64a42', 'M10 12h4v2h-4z'],
    ['#474449', 'M11 14h2v2h-2z']),
  'minecraft:desert_pyramid': glyph(
    ['#edba74', 'M2 7h6v7l4-6 4 6V7h6v14H2z'],
    ['#ffe1a0', 'M2 5h6v3H2zM16 5h6v3h-6zM8 15l4-7 4 7h-3l-1-2-2 3z'],
    ['#bc593a', 'M5 9l2 3-2 3-2-3zM19 9l2 3-2 3-2-3zM3 17h4v2H3zM17 17h4v2h-4z'],
    ['#784f42', 'M10 21v-4l2-2 2 2v4z']),
  'minecraft:jungle_pyramid': glyph(
    ['#729577', 'M2 17h3v-5h4V7h2V4h6v5h2v4h2v4h2v4H2z'],
    ['#bbce92', 'M2 17h6v-3h3v-3h7v2h-6v3H9v3H2zM11 5h6v2h-6z'],
    ['#355547', 'M12 21v-5h5v5z'], ['#6adb87', 'M4 10h3v3H6v4H4zM16 6h4v3h-2v3h-2z']),
  'minecraft:igloo': glyph(
    ['#accfe7', 'M2 14h2v-4h3V7h3V5h6v2h3v3h2v5h1v5H2z'],
    ['#f1fcff', 'M3 14h2v-4h3V8h3V6h4v2h3v2h-6v2H8v2zM2 16h6v2H2z'],
    ['#d9f4ff', 'M10 20v-6l3-3h4l4 4v5z'], ['#406783', 'M13 20v-5l2-2 3 2v5z']),
  'minecraft:ruined_portal': glyph(
    ['#a392c3', 'M3 21V3h10v4H7v10h8v-4h4v8z'],
    ['#574571', 'M4 4h3v3H4zM4 9h3v6H4zM8 18h6v3H8zM16 14h3v4h-3z'],
    ['#c569ff', 'M8 17l1-6 3 2 3-6 1 6-2 4z'], ['#ffe1fe', 'M11 17l3-5-1 5z'],
    ['#dec87e', 'M13 3h3v3h-3z']),
  'minecraft:shipwreck': glyph(
    ['#c68d65', 'M2 14l8 1 11-6-2 8-7 4-7-2z'], ['#835949', 'M4 16l7 2 8-4-1 3-6 3-6-2z'],
    ['#e1bc8d', 'M9 3h2v12H9z'], ['#f1e0ba', 'M8 4v9l-5-1 2-3zM12 4l5 4-5 3z'],
    ['#9bd7e8', 'M18 14h2v4h3l-4 4-4-3 1-2 2 1z']),
  'minecraft:buried_treasure': glyph(
    ['#d79750', 'M2 10l3-4h13l3 4v10H2z'], ['#794c38', 'M3 12h17v3H3zM4 17h12v2H4z'],
    ['#f1cc8c', 'M4 8h13l2 2H3zM5 11h2v8H5z'], ['#fff2ab', 'M10 12h3v4h-3z'],
    ['#ffcd39', 'M16 12l3 3 3-3 2 2-3 3 2 3-2 2-2-3-3 3-2-2 3-3-3-3z']),
  'minecraft:trail_ruins': glyph(
    ['#aeb1a0', 'M3 6h6v3H8v9h2v3H2v-3h2V9H3z'], ['#6a8377', 'M4 11h4v2H4zM4 15h3v2H4z'],
    ['#e0a078', 'M12 8h8v3h-1v2l3 3-2 5h-8l-2-5 3-3v-2h-1z'],
    ['#994f40', 'M12 9h8v2h-8zM12 16h8v2h-8z'], ['#ffe0ae', 'M16 13l3 3-3 3-3-3z']),
  'minecraft:fortress': glyph(
    ['#bd737d', 'M2 6h3v3h2V6h3v5h4V6h3v3h2V6h3v15h-7v-5l-3-2-3 2v5H2z'],
    ['#754450', 'M3 13h5v2H3zM16 17h5v2h-5zM3 18h4v2H3z'],
    ['#ff9a4f', 'M9 11l1-5 2 2 2-7 2 6-2 4z'], ['#ffed88', 'M11 11l2-5 1 3-1 2z']),
  'minecraft:bastion_remnant': glyph(
    ['#a79cab', 'M2 8h4V5h4v4h4V5h5v3h3v13H2z'], ['#544d5c', 'M4 10h16v9H4z'],
    ['#ffca52', 'M9 3l4-2 4 2v5l-4 2-4-2z'], ['#ffe992', 'M10 3l3-1 3 1-3 2z'],
    ['#d5bb96', 'M6 11h4v3H6zM15 11h3v3h-3zM8 15h8v4H8z'], ['#694b4b', 'M10 16h1v2h-1zM13 16h1v2h-1z']),
  'minecraft:ruined_portal_nether': glyph(
    ['#a29bb9', 'M4 3h8v4H8v10H4zM16 8h4v12h-9v-4h5z'],
    ['#584963', 'M5 4h5v2H5zM5 10h2v5H5zM17 10h2v4h-2z'],
    ['#f07869', 'M2 19l3-4 4 3 3-4 3 4 5-2 2 5H2z'],
    ['#ffcb64', 'M5 19l1-3 3 4zM13 18l1-5 2 4z'], ['#ec97ff', 'M9 15l2-6 2 2 2-5-1 7-3 3z']),
  'minecraft:end_city': glyph(
    ['#c099de', 'M3 11h7v10H3zM11 8h5v13h-5z'], ['#e9db9b', 'M5 14h3v4H5zM12 10h2v4h-2z'],
    ['#a96cc5', 'M1 11l5-6 6 6v2H1zM9 7l4-6 5 6v2H9z'],
    ['#ecbcf7', 'M1 11h10v2H1zM10 7h7v2h-7zM15 15l7-2-2 4-3 1z'],
    ['#f4edba', 'M17 7l5 4-5 2z']),
};

export const WAYPOINT_ICONS: WaypointIconDef[] = [
  { id: 'home', zh: '主基地', en: 'Home base', defaultColor: '#ffba77', svg: glyph(
    ['#ffbb7f', 'M2 11l10-9 10 9-2 2-8-7-8 7z'], ['#f3dbb4', 'M5 13l7-6 7 6v8h-5v-6h-4v6H5z'],
    ['#d17d60', 'M16 3h3v5l-3-2z']) },
  { id: 'portal', zh: '传送门', en: 'Portal', defaultColor: '#c894ff', svg: glyph(
    ['#d5b2ff', 'M5 2h14v20H5z'], ['#64418a', 'M7 5h10v14H7z'],
    ['#d389ed', 'M9 7h6v7h-4v2h5v2H9v-6h4V9H9z'], ['#fff0ff', 'M4 3h3v3H4zM17 18h3v3h-3z']) },
  { id: 'farm', zh: '生电农场', en: 'Redstone farm', defaultColor: '#a6dd78', svg: glyph(
    ['#b5e98b', 'M4 4l6 2 2 5-6-2zM19 2l-1 6-6 4 1-6zM10 10h3v7h-3z'],
    ['#c28d66', 'M2 16h20v5H2z'], ['#ff7770', 'M3 14h4v3h9v-4h4v5h-2v2H5v-3H3z']) },
  { id: 'chest', zh: '仓库宝藏', en: 'Storage', defaultColor: '#f7c762', svg: glyph(
    ['#e5a85e', 'M2 8l3-4h14l3 4v12H2z'], ['#835539', 'M3 11h18v3H3zM4 17h16v2H4z'],
    ['#ffe2a3', 'M4 7h16v2H4zM4 14h2v3H4zM18 14h2v3h-2z'], ['#ffdb4e', 'M10 10h4v6h-4z']) },
  { id: 'pickaxe', zh: '矿场', en: 'Mine', defaultColor: '#73e3d4', svg: glyph(
    ['#c99867', 'M3 18L15 6l3 3L6 21H3z'], ['#75e6d6', 'M6 3h9l6 6v9l-3-4-1-5-4-3-5-1z'],
    ['#c9fff1', 'M6 3h9l4 4-3-1-3-2H8z'], ['#977354', 'M4 20l5-5 1 1-5 5z']) },
  { id: 'skull', zh: '刷怪／危险', en: 'Mob or danger', defaultColor: '#ff9795', svg: glyph(
    ['#f5d8cd', 'M4 6l4-3h8l4 3v8l-3 2v4h-3v-2h-2v2H9v-2H7v-3l-3-1z'],
    ['#6c4750', 'M6 9h5v4H7zM14 9h4l-1 4h-4zM12 13l2 3h-4z'], ['#ff9493', 'M3 20h3v2H3zM19 20h3v2h-3z']) },
  { id: 'star', zh: '绝美打卡', en: 'Scenic spot', defaultColor: '#ffda73', svg: glyph(
    ['#ffe599', 'M12 1l3 7 8 1-6 5 2 8-7-4-7 4 2-8-6-5 8-1z'],
    ['#f9b951', 'M12 5v9l-6 5 6-3 5 3-2-6 5-3-7 1z'], ['#fff8db', 'M9 10l2-4v5l-5-1z']) },
  { id: 'flag', zh: '探索旗帜', en: 'Exploration flag', defaultColor: '#ff8b75', svg: glyph(
    ['#eed6ad', 'M4 2h3v18h4v2H2v-2h2z'], ['#ff9479', 'M7 4l7-1 6 2-3 4 4 4-8-1-6 2z'],
    ['#c75e60', 'M13 9l7-4-3 4 4 4-8-1z']) },
  { id: 'anchor', zh: '港口航标', en: 'Harbor', defaultColor: '#8fd9f0', svg: glyph(
    ['#9fdff0', 'M9 3l3-2 3 2v4l-2 1v2h4v2h-4v6l5-2-2-1 5-4v7l-2-1-7 5-7-5-2 1v-7l5 4-2 1 5 2v-6H7v-2h4V8L9 7z'],
    ['#345b70', 'M11 4h2v2h-2z'], ['#e0faff', 'M7 10h10v1H7z']) },
  { id: 'tree', zh: '稀有群系', en: 'Rare biome', defaultColor: '#8ddca4', svg: glyph(
    ['#c8946b', 'M10 12h4v8h3v2H7v-2h3z'], ['#6cb78b', 'M2 10h3V6h4V3h6v2h4v3h3v6h-3v3h-5v-2H8v2H4v-3H2z'],
    ['#bfeca9', 'M4 10h3V7h4V5h4v3h-4v3H7v2H4z'], ['#e8ccf1', 'M16 9h3v3h-3z']) },
];

const unknownStructure = glyph(['#bed0db', 'M12 2l9 10-9 10-9-10z'], ['#435568', 'M10 9h4v6h-4z']);

export function getStructureIconSvg(structureId: string, variant?: string | null): string {
  const variantKey = `${structureId}:${variant}`;
  if (variant && Object.prototype.hasOwnProperty.call(STRUCTURE_ICON_SVGS, variantKey)) {
    return STRUCTURE_ICON_SVGS[variantKey];
  }
  return Object.prototype.hasOwnProperty.call(STRUCTURE_ICON_SVGS, structureId)
    ? STRUCTURE_ICON_SVGS[structureId] : unknownStructure;
}

export function getWaypointIcon(iconId: string): WaypointIconDef {
  return WAYPOINT_ICONS.find(icon => icon.id === iconId) ?? WAYPOINT_ICONS[0];
}
