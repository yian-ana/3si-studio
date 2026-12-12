import type { MaterialRegion } from '../types';

interface SkpMaterialDefinition {
  name?: string;
  doubleSided?: boolean;
  extras?: { yianSkpMaterialId?: number };
}

export function pairLegacySkpMaterials(definitions: SkpMaterialDefinition[]) {
  const pairs = new Map<number, number>();
  if (definitions.some(material => Number.isSafeInteger(material.extras?.yianSkpMaterialId))) return pairs;

  const candidates = new Map<string, number[]>();
  definitions.forEach(({ doubleSided, ...material }, index) => {
    if (!material.name?.trim() || material.name === '默认材质' || typeof doubleSided !== 'boolean') return;
    // The SKP exporter writes material properties in a consistent key order.
    const signature = JSON.stringify(material);
    let indices = candidates.get(signature);
    if (!indices) candidates.set(signature, indices = []);
    indices.push(index);
  });
  for (const indices of candidates.values()) {
    if (indices.length !== 2) continue;
    const [first, second] = indices;
    if (definitions[first].doubleSided !== definitions[second].doubleSided) pairs.set(second, first);
  }
  return pairs;
}

export function regionKey(region: MaterialRegion) {
  return `${region.meshPath}:${region.materialIndex}`;
}

export function dedupeMaterialRegions(regions: MaterialRegion[]) {
  const seen = new Set<string>();
  return regions.filter((region) => {
    const key = regionKey(region);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function groupSlotsByMesh(regions: MaterialRegion[]) {
  const slots = new Map<string, Set<number>>();
  for (const { meshPath, materialIndex } of regions) {
    let indices = slots.get(meshPath);
    if (!indices) slots.set(meshPath, indices = new Set());
    indices.add(materialIndex);
  }
  return slots;
}
