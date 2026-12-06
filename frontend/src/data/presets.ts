import type { FilterExpr, Lang } from '../types/api';

export interface FinderPreset {
  id: string;
  zhName: string;
  enName: string;
  zhDesc: string;
  enDesc: string;
  accent: string;
  preferredVersion?: string;
  combinator: 'all' | 'any';
  conditions: FilterExpr[];
}

export const FINDER_PRESETS: FinderPreset[] = [
  {
    id: 'pale-garden-start',
    zhName: '苍白花园开局',
    enName: 'Pale Garden Spawn',
    zhDesc: '出生点 640 格内同时拥有 1.21.4 苍白花园与村庄',
    enDesc: 'Pale Garden + Village within 640 blocks of spawn',
    accent: '#94a3b8',
    preferredVersion: '1.21.4',
    combinator: 'all',
    conditions: [
      {
        op: 'biomeInArea',
        id: 'pale_garden_near',
        dimension: 'minecraft:overworld',
        center: { kind: 'spawn', method: 'estimate' },
        radius: 640,
        y: 64,
        step: 32,
        space: 'quart',
        oneOf: ['minecraft:pale_garden'],
      },
      {
        op: 'structureCount',
        id: 'village_near',
        dimension: 'minecraft:overworld',
        types: ['minecraft:village'],
        center: { kind: 'spawn', method: 'estimate' },
        radius: 480,
        min: 1,
        stage: 'biomeViable',
      },
    ],
  },
  {
    id: 'cherry-village-trial',
    zhName: '樱花村庄 + 试炼密室',
    enName: 'Cherry Village & Trials',
    zhDesc: '出生点 512 格内樱花树林、村庄与地下试炼密室兼得',
    enDesc: 'Cherry Grove, Village & Trial Chambers within 512 blocks',
    accent: '#f472b6',
    combinator: 'all',
    conditions: [
      {
        op: 'biomeInArea',
        id: 'cherry_near',
        dimension: 'minecraft:overworld',
        center: { kind: 'spawn', method: 'estimate' },
        radius: 512,
        y: 96,
        step: 32,
        space: 'quart',
        oneOf: ['minecraft:cherry_grove'],
      },
      {
        op: 'structureCount',
        id: 'village_start',
        dimension: 'minecraft:overworld',
        types: ['minecraft:village'],
        center: { kind: 'spawn', method: 'estimate' },
        radius: 400,
        min: 1,
        stage: 'biomeViable',
      },
      {
        op: 'structureCount',
        id: 'trial_start',
        dimension: 'minecraft:overworld',
        types: ['minecraft:trial_chambers'],
        center: { kind: 'spawn', method: 'estimate' },
        radius: 512,
        min: 1,
        stage: 'biomeViable',
      },
    ],
  },
  {
    id: 'mushroom-island',
    zhName: '出生点蘑菇岛',
    enName: 'Spawn Mushroom Island',
    zhDesc: '出生点 768 格内探索稀有安全蘑菇岛',
    enDesc: 'Rare Mushroom Fields within 768 blocks of spawn',
    accent: '#e879f9',
    combinator: 'all',
    conditions: [
      {
        op: 'biomeInArea',
        id: 'mushroom_near',
        dimension: 'minecraft:overworld',
        center: { kind: 'spawn', method: 'estimate' },
        radius: 768,
        y: 64,
        step: 32,
        space: 'quart',
        oneOf: ['minecraft:mushroom_fields'],
      },
    ],
  },
  {
    id: 'ancient-trial-combo',
    zhName: '远古城市 + 林地府邸',
    enName: 'Ancient City & Mansion',
    zhDesc: '原点 1024 格内同时具备远古城市与林地府邸',
    enDesc: 'Ancient City and Woodland Mansion within 1024 blocks of origin',
    accent: '#22d3ee',
    combinator: 'all',
    conditions: [
      {
        op: 'structureCount',
        id: 'ancient_near',
        dimension: 'minecraft:overworld',
        types: ['minecraft:ancient_city'],
        center: { kind: 'point', x: 0, z: 0 },
        radius: 1024,
        min: 1,
        stage: 'biomeViable',
      },
      {
        op: 'structureCount',
        id: 'mansion_near',
        dimension: 'minecraft:overworld',
        types: ['minecraft:mansion'],
        center: { kind: 'point', x: 0, z: 0 },
        radius: 1536,
        min: 1,
        stage: 'biomeViable',
      },
    ],
  },
  {
    id: 'quad-witch-hut',
    zhName: '四联女巫小屋',
    enName: 'Quad Witch Hut',
    zhDesc: '经典生电寻种：2048 格内 4 座间距 ≤ 256 格的女巫小屋集群',
    enDesc: 'Technical classic: 4 Witch Huts clustered within 256 blocks',
    accent: '#a855f7',
    combinator: 'all',
    conditions: [
      {
        op: 'structureCluster',
        id: 'quad_huts',
        dimension: 'minecraft:overworld',
        type: 'minecraft:swamp_hut',
        center: { kind: 'point', x: 0, z: 0 },
        radius: 2048,
        count: 4,
        maxPairDistance: 256,
        stage: 'biomeViable',
      },
    ],
  },
];

export function presetTitle(p: FinderPreset, lang: Lang): string {
  return lang === 'zh' ? p.zhName : p.enName;
}

export function presetDesc(p: FinderPreset, lang: Lang): string {
  return lang === 'zh' ? p.zhDesc : p.enDesc;
}
