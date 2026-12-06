import { getStructureIconSvg, getWaypointIcon } from '../data/customIcons';

const imageCache = new Map<string, HTMLImageElement | null>();

function encodeSvgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function getOrLoadImage(cacheKey: string, svg: string): HTMLImageElement | null {
  const existing = imageCache.get(cacheKey);
  if (existing !== undefined) {
    return existing && existing.complete && existing.naturalWidth > 0 ? existing : null;
  }

  imageCache.set(cacheKey, null);
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => {
    imageCache.set(cacheKey, img);
  };
  img.onerror = () => {
    imageCache.set(cacheKey, null);
  };
  img.src = encodeSvgDataUrl(svg);
  return null;
}

export function getStructureIconImage(
  structureId: string,
  variant?: string | null
): HTMLImageElement | null {
  const key = variant ? `struct:${structureId}:${variant}` : `struct:${structureId}`;
  return getOrLoadImage(key, getStructureIconSvg(structureId, variant));
}

export function getWaypointIconImage(iconId: string, color?: string): HTMLImageElement | null {
  const def = getWaypointIcon(iconId);
  const tint = color || def.defaultColor;
  const tintedSvg = def.svg.replaceAll('currentColor', tint);
  return getOrLoadImage(`wp:${def.id}:${tint}`, tintedSvg);
}

export function getStructureIconDataUrl(structureId: string, variant?: string | null): string {
  return encodeSvgDataUrl(getStructureIconSvg(structureId, variant));
}

export function getWaypointIconDataUrl(iconId: string, color?: string): string {
  const def = getWaypointIcon(iconId);
  const tint = color || def.defaultColor;
  return encodeSvgDataUrl(def.svg.replaceAll('currentColor', tint));
}
