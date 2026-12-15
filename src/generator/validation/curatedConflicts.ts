import type { CuratedConflict } from './types';

/**
 * New generator-owned rules. These are intentionally not imported from the
 * legacy configuration so the proof boundary remains standalone.
 */
export const CURATED_CONFLICTS: readonly CuratedConflict[] = Object.freeze([
  { firstSlug: 'sodium', secondSlug: 'optifine', reason: 'Rendering pipeline conflict' },
  { firstSlug: 'sodium', secondSlug: 'magnesium', reason: 'Duplicate renderer' },
  { firstSlug: 'iris', secondSlug: 'optifine', reason: 'Shader loader conflict' },
  { firstSlug: 'iris', secondSlug: 'oculus', reason: 'Loader-specific shader fork conflict' },
  { firstSlug: 'lithium', secondSlug: 'phosphor', reason: 'Overlapping optimization systems' },
  { firstSlug: 'xaeros-minimap', secondSlug: 'journeymap', reason: 'Duplicate minimap' },
  { firstSlug: 'xaeros-minimap', secondSlug: 'voxelmap', reason: 'Duplicate minimap' },
  { firstSlug: 'journeymap', secondSlug: 'voxelmap', reason: 'Duplicate minimap' },
  { firstSlug: 'jei', secondSlug: 'rei', reason: 'Duplicate recipe viewer' },
  { firstSlug: 'jei', secondSlug: 'emi', reason: 'Duplicate recipe viewer' },
  { firstSlug: 'rei', secondSlug: 'emi', reason: 'Duplicate recipe viewer' },
  { firstSlug: 'create', secondSlug: 'create-fabric', reason: 'Loader-specific fork conflict' },
]);
