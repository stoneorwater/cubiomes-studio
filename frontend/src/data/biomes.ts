import type { Lang } from '../types/api';

export interface BiomeMeta {
  zh: string;
  en: string;
  color: string;
  category: 'ocean' | 'plains' | 'forest' | 'mountain' | 'arid' | 'cold' | 'cave' | 'nether' | 'end' | 'special';
  isVariant?: boolean;
  parent?: string;
}

/**
 * Complete vanilla Java 1.18 – 1.21.4 biome catalog with base vs variant classification.
 */
export const BIOME_CATALOG: Record<string, BiomeMeta> = {
  // Oceans & Rivers
  'minecraft:ocean': { zh: '海洋', en: 'Ocean', color: '#000070', category: 'ocean', isVariant: false },
  'minecraft:deep_ocean': { zh: '深海', en: 'Deep Ocean', color: '#000030', category: 'ocean', isVariant: true, parent: 'minecraft:ocean' },
  'minecraft:warm_ocean': { zh: '暖水海洋', en: 'Warm Ocean', color: '#00ac9c', category: 'ocean', isVariant: true, parent: 'minecraft:ocean' },
  'minecraft:deep_warm_ocean': { zh: '暖水深海', en: 'Deep Warm Ocean', color: '#000050', category: 'ocean', isVariant: true, parent: 'minecraft:ocean' },
  'minecraft:lukewarm_ocean': { zh: '温水海洋', en: 'Lukewarm Ocean', color: '#000090', category: 'ocean', isVariant: true, parent: 'minecraft:ocean' },
  'minecraft:deep_lukewarm_ocean': { zh: '温水深海', en: 'Deep Lukewarm Ocean', color: '#000040', category: 'ocean', isVariant: true, parent: 'minecraft:ocean' },
  'minecraft:cold_ocean': { zh: '冷水海洋', en: 'Cold Ocean', color: '#202070', category: 'ocean', isVariant: true, parent: 'minecraft:ocean' },
  'minecraft:deep_cold_ocean': { zh: '冷水深海', en: 'Deep Cold Ocean', color: '#202038', category: 'ocean', isVariant: true, parent: 'minecraft:ocean' },
  'minecraft:frozen_ocean': { zh: '冻洋', en: 'Frozen Ocean', color: '#7070d6', category: 'ocean', isVariant: true, parent: 'minecraft:ocean' },
  'minecraft:deep_frozen_ocean': { zh: '冰冻深海', en: 'Deep Frozen Ocean', color: '#404090', category: 'ocean', isVariant: true, parent: 'minecraft:ocean' },
  'minecraft:river': { zh: '河流', en: 'River', color: '#0000ff', category: 'ocean', isVariant: false },
  'minecraft:frozen_river': { zh: '冻河', en: 'Frozen River', color: '#a0a0ff', category: 'ocean', isVariant: true, parent: 'minecraft:river' },
  'minecraft:beach': { zh: '沙滩', en: 'Beach', color: '#fade55', category: 'plains', isVariant: false },
  'minecraft:snowy_beach': { zh: '积雪沙滩', en: 'Snowy Beach', color: '#faf0c0', category: 'cold', isVariant: true, parent: 'minecraft:beach' },
  'minecraft:stony_shore': { zh: '石岸', en: 'Stony Shore', color: '#a2a284', category: 'mountain', isVariant: true, parent: 'minecraft:beach' },

  // Plains & Meadows & Swamps
  'minecraft:plains': { zh: '平原', en: 'Plains', color: '#8db360', category: 'plains', isVariant: false },
  'minecraft:sunflower_plains': { zh: '向日葵平原', en: 'Sunflower Plains', color: '#b5db88', category: 'plains', isVariant: true, parent: 'minecraft:plains' },
  'minecraft:meadow': { zh: '草甸', en: 'Meadow', color: '#8ca470', category: 'mountain', isVariant: false },
  'minecraft:cherry_grove': { zh: '樱花树林', en: 'Cherry Grove', color: '#f7b9cb', category: 'special', isVariant: false },
  'minecraft:swamp': { zh: '沼泽', en: 'Swamp', color: '#07f9b2', category: 'plains', isVariant: false },
  'minecraft:mangrove_swamp': { zh: '红树林沼泽', en: 'Mangrove Swamp', color: '#24c48e', category: 'special', isVariant: true, parent: 'minecraft:swamp' },
  'minecraft:mushroom_fields': { zh: '蘑菇岛', en: 'Mushroom Fields', color: '#ff00ff', category: 'special', isVariant: false },

  // Forests & Taiga & Jungle
  'minecraft:forest': { zh: '森林', en: 'Forest', color: '#056621', category: 'forest', isVariant: false },
  'minecraft:flower_forest': { zh: '繁花森林', en: 'Flower Forest', color: '#2d8e49', category: 'forest', isVariant: true, parent: 'minecraft:forest' },
  'minecraft:birch_forest': { zh: '桦木森林', en: 'Birch Forest', color: '#307444', category: 'forest', isVariant: false },
  'minecraft:old_growth_birch_forest': { zh: '原始桦木森林', en: 'Old Growth Birch Forest', color: '#589c6c', category: 'forest', isVariant: true, parent: 'minecraft:birch_forest' },
  'minecraft:dark_forest': { zh: '黑森林', en: 'Dark Forest', color: '#40511a', category: 'forest', isVariant: false },
  'minecraft:pale_garden': { zh: '苍白花园', en: 'Pale Garden', color: '#696d95', category: 'special', isVariant: false },
  'minecraft:taiga': { zh: '针叶林', en: 'Taiga', color: '#0b6659', category: 'forest', isVariant: false },
  'minecraft:old_growth_pine_taiga': { zh: '原始松木针叶林', en: 'Old Growth Pine Taiga', color: '#596651', category: 'forest', isVariant: true, parent: 'minecraft:taiga' },
  'minecraft:old_growth_spruce_taiga': { zh: '原始云杉针叶林', en: 'Old Growth Spruce Taiga', color: '#818e79', category: 'forest', isVariant: true, parent: 'minecraft:taiga' },
  'minecraft:snowy_taiga': { zh: '积雪针叶林', en: 'Snowy Taiga', color: '#31554a', category: 'cold', isVariant: true, parent: 'minecraft:taiga' },
  'minecraft:jungle': { zh: '丛林', en: 'Jungle', color: '#537b09', category: 'forest', isVariant: false },
  'minecraft:sparse_jungle': { zh: '稀疏丛林', en: 'Sparse Jungle', color: '#628b17', category: 'forest', isVariant: true, parent: 'minecraft:jungle' },
  'minecraft:bamboo_jungle': { zh: '竹林', en: 'Bamboo Jungle', color: '#768e14', category: 'forest', isVariant: true, parent: 'minecraft:jungle' },

  // Arid & Badlands
  'minecraft:desert': { zh: '沙漠', en: 'Desert', color: '#fa9418', category: 'arid', isVariant: false },
  'minecraft:savanna': { zh: '热带草原', en: 'Savanna', color: '#bdb25f', category: 'arid', isVariant: false },
  'minecraft:savanna_plateau': { zh: '热带高原', en: 'Savanna Plateau', color: '#a79d64', category: 'arid', isVariant: true, parent: 'minecraft:savanna' },
  'minecraft:windswept_savanna': { zh: '风袭热带草原', en: 'Windswept Savanna', color: '#e5da87', category: 'arid', isVariant: true, parent: 'minecraft:savanna' },
  'minecraft:badlands': { zh: '恶地', en: 'Badlands', color: '#d94515', category: 'arid', isVariant: false },
  'minecraft:wooded_badlands': { zh: '疏林恶地', en: 'Wooded Badlands', color: '#b09765', category: 'arid', isVariant: true, parent: 'minecraft:badlands' },
  'minecraft:eroded_badlands': { zh: '风蚀恶地', en: 'Eroded Badlands', color: '#ff6d3d', category: 'arid', isVariant: true, parent: 'minecraft:badlands' },

  // Cold & Mountains
  'minecraft:snowy_plains': { zh: '雪原', en: 'Snowy Plains', color: '#ffffff', category: 'cold', isVariant: false },
  'minecraft:ice_spikes': { zh: '冰刺之地', en: 'Ice Spikes', color: '#b4dcdc', category: 'special', isVariant: true, parent: 'minecraft:snowy_plains' },
  'minecraft:grove': { zh: '雪林', en: 'Grove', color: '#dfece5', category: 'cold', isVariant: false },
  'minecraft:snowy_slopes': { zh: '积雪山坡', en: 'Snowy Slopes', color: '#d6e3f0', category: 'mountain', isVariant: false },
  'minecraft:jagged_peaks': { zh: '尖峭山峰', en: 'Jagged Peaks', color: '#e3ecff', category: 'mountain', isVariant: false },
  'minecraft:frozen_peaks': { zh: '冰封山峰', en: 'Frozen Peaks', color: '#c4dbf5', category: 'mountain', isVariant: true, parent: 'minecraft:jagged_peaks' },
  'minecraft:stony_peaks': { zh: '裸岩山峰', en: 'Stony Peaks', color: '#8e969e', category: 'mountain', isVariant: true, parent: 'minecraft:jagged_peaks' },
  'minecraft:windswept_hills': { zh: '风袭丘陵', en: 'Windswept Hills', color: '#606060', category: 'mountain', isVariant: false },
  'minecraft:windswept_gravelly_hills': { zh: '风袭沙砾丘陵', en: 'Windswept Gravelly Hills', color: '#787878', category: 'mountain', isVariant: true, parent: 'minecraft:windswept_hills' },
  'minecraft:windswept_forest': { zh: '风袭森林', en: 'Windswept Forest', color: '#507050', category: 'mountain', isVariant: true, parent: 'minecraft:windswept_hills' },

  // Underground Caves
  'minecraft:dripstone_caves': { zh: '溶洞', en: 'Dripstone Caves', color: '#c1a58f', category: 'cave', isVariant: false },
  'minecraft:lush_caves': { zh: '繁茂洞穴', en: 'Lush Caves', color: '#7ba331', category: 'cave', isVariant: false },
  'minecraft:deep_dark': { zh: '深暗之域', en: 'Deep Dark', color: '#0b2530', category: 'cave', isVariant: false },

  // Nether
  'minecraft:nether_wastes': { zh: '下界荒地', en: 'Nether Wastes', color: '#bf3b3b', category: 'nether', isVariant: false },
  'minecraft:soul_sand_valley': { zh: '灵魂沙峡谷', en: 'Soul Sand Valley', color: '#5e3830', category: 'nether', isVariant: false },
  'minecraft:crimson_forest': { zh: '绯红森林', en: 'Crimson Forest', color: '#dd0808', category: 'nether', isVariant: false },
  'minecraft:warped_forest': { zh: '诡异森林', en: 'Warped Forest', color: '#49907b', category: 'nether', isVariant: false },
  'minecraft:basalt_deltas': { zh: '玄武岩三角洲', en: 'Basalt Deltas', color: '#403636', category: 'nether', isVariant: false },

  // End
  'minecraft:the_end': { zh: '末地', en: 'The End', color: '#8080ff', category: 'end', isVariant: false },
  'minecraft:small_end_islands': { zh: '末地小型岛屿', en: 'Small End Islands', color: '#4b4bab', category: 'end', isVariant: true, parent: 'minecraft:the_end' },
  'minecraft:end_midlands': { zh: '末地内陆', en: 'End Midlands', color: '#c9c959', category: 'end', isVariant: true, parent: 'minecraft:the_end' },
  'minecraft:end_highlands': { zh: '末地高地', en: 'End Highlands', color: '#e5e585', category: 'end', isVariant: false },
  'minecraft:end_barrens': { zh: '末地荒地', en: 'End Barrens', color: '#a3a358', category: 'end', isVariant: true, parent: 'minecraft:the_end' },
  'minecraft:the_void': { zh: '虚空', en: 'The Void', color: '#05070a', category: 'end', isVariant: true, parent: 'minecraft:the_end' },

  // Legacy pre-1.18 Biomes & Mutated Variants (Beta 1.7.3 – 1.17.1)
  'minecraft:mountains': { zh: '山地', en: 'Mountains', color: '#606060', category: 'mountain', isVariant: false },
  'minecraft:snowy_tundra': { zh: '积雪的冻原', en: 'Snowy Tundra', color: '#ffffff', category: 'cold', isVariant: false },
  'minecraft:snowy_mountains': { zh: '雪山', en: 'Snowy Mountains', color: '#a0a0a0', category: 'cold', isVariant: true, parent: 'minecraft:snowy_tundra' },
  'minecraft:mushroom_field_shore': { zh: '蘑菇岛岸', en: 'Mushroom Field Shore', color: '#a000ff', category: 'special', isVariant: true, parent: 'minecraft:mushroom_fields' },
  'minecraft:desert_hills': { zh: '沙漠丘陵', en: 'Desert Hills', color: '#d25f12', category: 'arid', isVariant: true, parent: 'minecraft:desert' },
  'minecraft:wooded_hills': { zh: '繁茂丘陵', en: 'Wooded Hills', color: '#22551c', category: 'forest', isVariant: true, parent: 'minecraft:forest' },
  'minecraft:taiga_hills': { zh: '针叶林丘陵', en: 'Taiga Hills', color: '#163933', category: 'forest', isVariant: true, parent: 'minecraft:taiga' },
  'minecraft:mountain_edge': { zh: '山地边缘', en: 'Mountain Edge', color: '#72789a', category: 'mountain', isVariant: true, parent: 'minecraft:mountains' },
  'minecraft:jungle_hills': { zh: '丛林丘陵', en: 'Jungle Hills', color: '#2c4205', category: 'forest', isVariant: true, parent: 'minecraft:jungle' },
  'minecraft:jungle_edge': { zh: '丛林边缘', en: 'Jungle Edge', color: '#628b17', category: 'forest', isVariant: true, parent: 'minecraft:jungle' },
  'minecraft:stone_shore': { zh: '石岸', en: 'Stone Shore', color: '#a2a284', category: 'mountain', isVariant: true, parent: 'minecraft:beach' },
  'minecraft:birch_forest_hills': { zh: '桦木森林丘陵', en: 'Birch Forest Hills', color: '#1f5f32', category: 'forest', isVariant: true, parent: 'minecraft:birch_forest' },
  'minecraft:snowy_taiga_hills': { zh: '积雪针叶林丘陵', en: 'Snowy Taiga Hills', color: '#243f36', category: 'cold', isVariant: true, parent: 'minecraft:snowy_taiga' },
  'minecraft:giant_tree_taiga': { zh: '巨型针叶林', en: 'Giant Tree Taiga', color: '#596651', category: 'forest', isVariant: false },
  'minecraft:giant_tree_taiga_hills': { zh: '巨型针叶林丘陵', en: 'Giant Tree Taiga Hills', color: '#454f3e', category: 'forest', isVariant: true, parent: 'minecraft:giant_tree_taiga' },
  'minecraft:wooded_mountains': { zh: '繁茂山地', en: 'Wooded Mountains', color: '#507050', category: 'mountain', isVariant: true, parent: 'minecraft:mountains' },
  'minecraft:wooded_badlands_plateau': { zh: '繁茂恶地高原', en: 'Wooded Badlands Plateau', color: '#b09765', category: 'arid', isVariant: true, parent: 'minecraft:badlands' },
  'minecraft:badlands_plateau': { zh: '恶地高原', en: 'Badlands Plateau', color: '#ca8c65', category: 'arid', isVariant: true, parent: 'minecraft:badlands' },
  'minecraft:seasonal_forest': { zh: '季节性森林', en: 'Seasonal Forest', color: '#4c8e33', category: 'forest', isVariant: false },
  'minecraft:rainforest': { zh: '雨林', en: 'Rainforest', color: '#1b6d1b', category: 'forest', isVariant: false },
  'minecraft:shrubland': { zh: '灌木地', en: 'Shrubland', color: '#7ea35a', category: 'plains', isVariant: false },
  'minecraft:desert_lakes': { zh: '沙漠湖泊', en: 'Desert Lakes', color: '#ffbc40', category: 'arid', isVariant: true, parent: 'minecraft:desert' },
  'minecraft:gravelly_mountains': { zh: '沙砾山地', en: 'Gravelly Mountains', color: '#888888', category: 'mountain', isVariant: true, parent: 'minecraft:mountains' },
  'minecraft:taiga_mountains': { zh: '针叶林山地', en: 'Taiga Mountains', color: '#338e81', category: 'forest', isVariant: true, parent: 'minecraft:taiga' },
  'minecraft:swamp_hills': { zh: '沼泽丘陵', en: 'Swamp Hills', color: '#2fffda', category: 'plains', isVariant: true, parent: 'minecraft:swamp' },
  'minecraft:modified_jungle': { zh: '丛林变种', en: 'Modified Jungle', color: '#7ba331', category: 'forest', isVariant: true, parent: 'minecraft:jungle' },
  'minecraft:modified_jungle_edge': { zh: '丛林边缘变种', en: 'Modified Jungle Edge', color: '#8ab33f', category: 'forest', isVariant: true, parent: 'minecraft:jungle' },
  'minecraft:tall_birch_forest': { zh: '高大桦木森林', en: 'Tall Birch Forest', color: '#589c6c', category: 'forest', isVariant: true, parent: 'minecraft:birch_forest' },
  'minecraft:tall_birch_hills': { zh: '高大桦木丘陵', en: 'Tall Birch Hills', color: '#47875a', category: 'forest', isVariant: true, parent: 'minecraft:birch_forest' },
  'minecraft:dark_forest_hills': { zh: '黑森林丘陵', en: 'Dark Forest Hills', color: '#687942', category: 'forest', isVariant: true, parent: 'minecraft:dark_forest' },
  'minecraft:snowy_taiga_mountains': { zh: '积雪针叶林山地', en: 'Snowy Taiga Mountains', color: '#597d72', category: 'cold', isVariant: true, parent: 'minecraft:snowy_taiga' },
  'minecraft:giant_spruce_taiga': { zh: '巨型云杉针叶林', en: 'Giant Spruce Taiga', color: '#818e79', category: 'forest', isVariant: true, parent: 'minecraft:giant_tree_taiga' },
  'minecraft:giant_spruce_taiga_hills': { zh: '巨型云杉针叶林丘陵', en: 'Giant Spruce Taiga Hills', color: '#6d7766', category: 'forest', isVariant: true, parent: 'minecraft:giant_tree_taiga' },
  'minecraft:modified_gravelly_mountains': { zh: '沙砾山地+', en: 'Gravelly Mountains+', color: '#789878', category: 'mountain', isVariant: true, parent: 'minecraft:mountains' },
  'minecraft:shattered_savanna': { zh: '破碎的热带草原', en: 'Shattered Savanna', color: '#e5da87', category: 'arid', isVariant: true, parent: 'minecraft:savanna' },
  'minecraft:shattered_savanna_plateau': { zh: '破碎的热带高原', en: 'Shattered Savanna Plateau', color: '#cfc58c', category: 'arid', isVariant: true, parent: 'minecraft:savanna' },
  'minecraft:modified_wooded_badlands_plateau': { zh: '繁茂恶地高原变种', en: 'Modified Wooded Badlands Plateau', color: '#d8bf8d', category: 'arid', isVariant: true, parent: 'minecraft:badlands' },
  'minecraft:modified_badlands_plateau': { zh: '恶地高原变种', en: 'Modified Badlands Plateau', color: '#f2b48d', category: 'arid', isVariant: true, parent: 'minecraft:badlands' },
  'minecraft:bamboo_jungle_hills': { zh: '竹林丘陵', en: 'Bamboo Jungle Hills', color: '#3b470a', category: 'forest', isVariant: true, parent: 'minecraft:jungle' },
};

export function isBiomeVariant(biomeId: string): boolean {
  return Boolean(BIOME_CATALOG[biomeId]?.isVariant);
}

export function getBiomeLabel(biomeId: string, lang: Lang): string {
  const entry = BIOME_CATALOG[biomeId];
  if (entry) return lang === 'zh' ? entry.zh : entry.en;
  const clean = biomeId.replace(/^minecraft:/, '').replace(/_/g, ' ');
  return clean.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function getBiomeColor(biomeId: string, fallback?: string): string {
  return fallback || BIOME_CATALOG[biomeId]?.color || '#64748b';
}
