import type { Dim, Lang } from '../types/api';

export interface StructureMeta {
  id: string;
  zh: string;
  en: string;
  short: string;
  color: string;
  bg: string;
  dimension: Dim;
  defaultEnabled: boolean;
}

export const STRUCTURE_CATALOG: Record<string, StructureMeta> = {
  'minecraft:village': {
    id: 'minecraft:village',
    zh: '村庄',
    en: 'Village',
    short: 'V',
    color: '#fbbf24',
    bg: '#422006',
    dimension: 'minecraft:overworld',
    defaultEnabled: true,
  },
  'minecraft:ancient_city': {
    id: 'minecraft:ancient_city',
    zh: '远古城市',
    en: 'Ancient City',
    short: 'AC',
    color: '#22d3ee',
    bg: '#083344',
    dimension: 'minecraft:overworld',
    defaultEnabled: true,
  },
  'minecraft:trial_chambers': {
    id: 'minecraft:trial_chambers',
    zh: '试炼密室',
    en: 'Trial Chambers',
    short: 'TC',
    color: '#fb923c',
    bg: '#431407',
    dimension: 'minecraft:overworld',
    defaultEnabled: true,
  },
  'minecraft:mansion': {
    id: 'minecraft:mansion',
    zh: '林地府邸',
    en: 'Woodland Mansion',
    short: 'WM',
    color: '#a78bfa',
    bg: '#2e1065',
    dimension: 'minecraft:overworld',
    defaultEnabled: true,
  },
  'minecraft:monument': {
    id: 'minecraft:monument',
    zh: '海底神殿',
    en: 'Ocean Monument',
    short: 'OM',
    color: '#2dd4bf',
    bg: '#042f2e',
    dimension: 'minecraft:overworld',
    defaultEnabled: true,
  },
  'minecraft:ocean_ruin': {
    id: 'minecraft:ocean_ruin',
    zh: '海底废墟',
    en: 'Ocean Ruin',
    short: 'OR',
    color: '#38bdf8',
    bg: '#082f49',
    dimension: 'minecraft:overworld',
    defaultEnabled: false,
  },
  'minecraft:stronghold': {
    id: 'minecraft:stronghold',
    zh: '要塞',
    en: 'Stronghold',
    short: 'SH',
    color: '#34d399',
    bg: '#022c22',
    dimension: 'minecraft:overworld',
    defaultEnabled: true,
  },
  'minecraft:swamp_hut': {
    id: 'minecraft:swamp_hut',
    zh: '女巫小屋',
    en: 'Witch Hut',
    short: 'WH',
    color: '#c084fc',
    bg: '#3b0764',
    dimension: 'minecraft:overworld',
    defaultEnabled: true,
  },
  'minecraft:mineshaft': {
    id: 'minecraft:mineshaft',
    zh: '废弃矿井',
    en: 'Mineshaft',
    short: 'MS',
    color: '#d97706',
    bg: '#451a03',
    dimension: 'minecraft:overworld',
    defaultEnabled: false,
  },
  'minecraft:ruined_portal': {
    id: 'minecraft:ruined_portal',
    zh: '废弃传送门',
    en: 'Ruined Portal',
    short: 'RP',
    color: '#e879f9',
    bg: '#4a044e',
    dimension: 'minecraft:overworld',
    defaultEnabled: false,
  },
  'minecraft:igloo': {
    id: 'minecraft:igloo',
    zh: '雪屋',
    en: 'Igloo',
    short: 'IG',
    color: '#e0f2fe',
    bg: '#0c4a6e',
    dimension: 'minecraft:overworld',
    defaultEnabled: true,
  },
  'minecraft:igloo_basement': {
    id: 'minecraft:igloo_basement',
    zh: '雪屋 (含地下室)',
    en: 'Igloo (Basement)',
    short: 'IB',
    color: '#fde68a',
    bg: '#164e63',
    dimension: 'minecraft:overworld',
    defaultEnabled: false,
  },
  'minecraft:iron_vein': {
    id: 'minecraft:iron_vein',
    zh: '大型铁矿脉',
    en: 'Iron Ore Vein',
    short: 'Fe',
    color: '#e2e8f0',
    bg: '#334155',
    dimension: 'minecraft:overworld',
    defaultEnabled: false,
  },
  'minecraft:copper_vein': {
    id: 'minecraft:copper_vein',
    zh: '大型铜矿脉',
    en: 'Copper Ore Vein',
    short: 'Cu',
    color: '#f97316',
    bg: '#431407',
    dimension: 'minecraft:overworld',
    defaultEnabled: false,
  },
  'minecraft:pillager_outpost': {
    id: 'minecraft:pillager_outpost',
    zh: '掠夺者前哨站',
    en: 'Pillager Outpost',
    short: 'PO',
    color: '#f87171',
    bg: '#450a0a',
    dimension: 'minecraft:overworld',
    defaultEnabled: false,
  },
  'minecraft:desert_pyramid': {
    id: 'minecraft:desert_pyramid',
    zh: '沙漠神殿',
    en: 'Desert Temple',
    short: 'DT',
    color: '#fcd34d',
    bg: '#451a03',
    dimension: 'minecraft:overworld',
    defaultEnabled: false,
  },
  'minecraft:desert_well': {
    id: 'minecraft:desert_well',
    zh: '沙漠水井',
    en: 'Desert Well',
    short: 'DW',
    color: '#fde68a',
    bg: '#451a03',
    dimension: 'minecraft:overworld',
    defaultEnabled: false,
  },
  'minecraft:jungle_pyramid': {
    id: 'minecraft:jungle_pyramid',
    zh: '丛林神庙',
    en: 'Jungle Temple',
    short: 'JT',
    color: '#86efac',
    bg: '#052e16',
    dimension: 'minecraft:overworld',
    defaultEnabled: false,
  },
  'minecraft:shipwreck': {
    id: 'minecraft:shipwreck',
    zh: '沉船',
    en: 'Shipwreck',
    short: 'SW',
    color: '#93c5fd',
    bg: '#172554',
    dimension: 'minecraft:overworld',
    defaultEnabled: false,
  },
  'minecraft:buried_treasure': {
    id: 'minecraft:buried_treasure',
    zh: '埋藏的宝藏',
    en: 'Buried Treasure',
    short: 'BT',
    color: '#fde047',
    bg: '#422006',
    dimension: 'minecraft:overworld',
    defaultEnabled: false,
  },
  'minecraft:trail_ruins': {
    id: 'minecraft:trail_ruins',
    zh: '古迹废墟',
    en: 'Trail Ruins',
    short: 'TR',
    color: '#fdba74',
    bg: '#431407',
    dimension: 'minecraft:overworld',
    defaultEnabled: false,
  },
  'minecraft:fortress': {
    id: 'minecraft:fortress',
    zh: '下界要塞',
    en: 'Nether Fortress',
    short: 'NF',
    color: '#fb7185',
    bg: '#4c0519',
    dimension: 'minecraft:the_nether',
    defaultEnabled: true,
  },
  'minecraft:bastion_remnant': {
    id: 'minecraft:bastion_remnant',
    zh: '堡垒遗迹',
    en: 'Bastion Remnant',
    short: 'BR',
    color: '#facc15',
    bg: '#422006',
    dimension: 'minecraft:the_nether',
    defaultEnabled: true,
  },
  'minecraft:ruined_portal_nether': {
    id: 'minecraft:ruined_portal_nether',
    zh: '下界废弃传送门',
    en: 'Nether Ruined Portal',
    short: 'RP',
    color: '#e879f9',
    bg: '#4a044e',
    dimension: 'minecraft:the_nether',
    defaultEnabled: true,
  },
  'minecraft:end_city': {
    id: 'minecraft:end_city',
    zh: '末地城',
    en: 'End City',
    short: 'EC',
    color: '#d8b4fe',
    bg: '#3b0764',
    dimension: 'minecraft:the_end',
    defaultEnabled: true,
  },
  'minecraft:end_city_ship': {
    id: 'minecraft:end_city_ship',
    zh: '末地城 (含船)',
    en: 'End City (Ship)',
    short: 'ES',
    color: '#f5d0fe',
    bg: '#581c87',
    dimension: 'minecraft:the_end',
    defaultEnabled: false,
  },
  'minecraft:end_gateway': {
    id: 'minecraft:end_gateway',
    zh: '末地折跃门',
    en: 'End Gateway',
    short: 'EG',
    color: '#a855f7',
    bg: '#1e1b4b',
    dimension: 'minecraft:the_end',
    defaultEnabled: true,
  },
};

export function getStructureMeta(id: string): StructureMeta {
  const existing = STRUCTURE_CATALOG[id];
  if (existing) return existing;
  const clean = id.replace(/^minecraft:/, '').replace(/_/g, ' ');
  const label = clean.replace(/\b\w/g, (c) => c.toUpperCase());
  return {
    id,
    zh: label,
    en: label,
    short: label.slice(0, 2).toUpperCase(),
    color: '#94a3b8',
    bg: '#1e293b',
    dimension: 'minecraft:overworld',
    defaultEnabled: false,
  };
}

export function getStructureLabel(id: string, lang: Lang, variant?: string | null): string {
  const meta = getStructureMeta(id);
  const base = lang === 'zh' ? meta.zh : meta.en;
  if (!variant) return base;
  if (variant === 'ship' && id === 'minecraft:end_city') {
    return lang === 'zh' ? `${base} · 含末地船` : `${base} · End Ship`;
  }
  if (variant === 'basement' && id === 'minecraft:igloo') {
    return lang === 'zh' ? `${base} · 含地下室` : `${base} · Basement`;
  }
  if (variant === 'giant') {
    return lang === 'zh' ? `${base} · 巨型` : `${base} · Giant`;
  }
  return `${base} (${variant})`;
}
