/**
 * LLM Mod Selector
 *
 * Uses Claude to select the best mods from the candidate pool.
 * Targets 30-45 primary mods with slot-based organization.
 */

import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import {
  CandidatePool,
  CandidateSummary,
  LLMSelectionResult,
  ModLoader,
  BaselineEntry,
  SlotPick,
} from '../types';
import { slotDefinitions } from '../config/slots';
import { defaultPipelineConfig, detectThemeType, getSlotTargetsForTheme } from '../config/pipeline';
import baselineConfig from '../config/baseline.json';

const LLM_MODEL = 'claude-sonnet-4-20250514';
const MAX_TOKENS = 8192; // Increased for larger outputs

// Extended schema for multiple picks per slot (more lenient)
const SlotPickSchema = z.object({
  pick: z.string(),
  alternates: z.array(z.string()).optional().default([]),
  why: z.string().optional().default(''),
});

const SlotPicksSchema = z.object({
  picks: z.array(SlotPickSchema),
});

const AvoidEntrySchema = z.object({
  id: z.string(),
  reason: z.string().optional().default(''),
});

const LLMSelectionSchema = z.object({
  slots: z.record(z.string(), SlotPicksSchema),
  global_notes: z.array(z.string()).optional().default([]),
  avoid: z.array(AvoidEntrySchema).optional().default([]),
});

// Legacy schema for backwards compatibility (more lenient)
const LegacyLLMSelectionSchema = z.object({
  slots: z.record(z.string(), SlotPickSchema),
  global_notes: z.array(z.string()).optional().default([]),
  avoid: z.array(AvoidEntrySchema).optional().default([]),
});

function getBaseline(mcVersion: string, loader: ModLoader): BaselineEntry[] {
  const config = baselineConfig as Record<string, Record<string, BaselineEntry[]>>;
  const loaderBaseline = config[loader] || {};

  if (loaderBaseline[mcVersion]) {
    return loaderBaseline[mcVersion];
  }

  const majorMinor = mcVersion.split('.').slice(0, 2).join('.');
  if (loaderBaseline[majorMinor]) {
    return loaderBaseline[majorMinor];
  }

  const versions = Object.keys(loaderBaseline).sort().reverse();
  return versions.length > 0 ? loaderBaseline[versions[0]] : [];
}

function formatCandidateCompact(c: CandidateSummary): string {
  const dlFormatted = c.downloads > 1000000
    ? `${(c.downloads / 1000000).toFixed(1)}M`
    : c.downloads > 1000
    ? `${(c.downloads / 1000).toFixed(0)}K`
    : String(c.downloads);

  return `- "${c.id}" | ${c.title} | ${c.signals.slice(0, 3).join(',')} | ${dlFormatted} dl | ${c.requiredDepsCount} deps`;
}

function formatCandidatesForPrompt(pool: CandidatePool, slotTargets: ReturnType<typeof getSlotTargetsForTheme>): string {
  const sections: string[] = [];

  for (const slot of slotDefinitions) {
    const candidates = pool.bySlot[slot.id] || [];
    if (candidates.length === 0) continue;

    const target = slotTargets[slot.id as keyof typeof slotTargets];
    const targetStr = target ? `(target: ${target.min}-${target.max} picks)` : '';

    // Show more candidates per slot for better selection
    const candidateList = candidates
      .slice(0, 25)
      .map(formatCandidateCompact)
      .join('\n');

    sections.push(`## ${slot.name} [${slot.id}] ${targetStr}
${slot.required ? 'REQUIRED' : 'Optional'} - ${slot.description}
${candidateList}`);
  }

  return sections.join('\n\n');
}

function buildSystemPrompt(targetMods: number): string {
  return `You are an expert Minecraft mod curator creating cohesive, feature-rich mod packs.

TARGET: Select ${targetMods} primary mods (excluding dependencies) that work well together.

SELECTION CRITERIA (in order of priority):
1. Theme relevance - mods should strongly match the requested theme
2. Feature richness - prefer mods that add substantial content
3. Compatibility - avoid known conflicts, consider dependencies
4. Quality - prefer popular, well-maintained mods (high downloads, recent updates)
5. Cohesion - mods should complement each other

RULES:
- ONLY use mod IDs from the provided candidate list (the quoted strings)
- Select MULTIPLE mods per slot where appropriate (use "picks" array)
- For overlapping functionality (minimaps, recipe viewers), pick ONE winner
- Prefer "overhaul" and "expansion" mods for content slots
- Include alternates only for conflict resolution

OUTPUT FORMAT (strict JSON):
{
  "slots": {
    "slot_id": {
      "picks": [
        {"pick": "mod_id", "alternates": ["alt_id"], "why": "reason"},
        {"pick": "mod_id_2", "alternates": [], "why": "reason"}
      ]
    }
  },
  "global_notes": ["compatibility notes", "theme coherence notes"],
  "avoid": [{"id": "mod_id", "reason": "why to avoid"}]
}`;
}

function buildUserPrompt(
  theme: string,
  mcVersion: string,
  loader: ModLoader,
  pool: CandidatePool,
  baseline: BaselineEntry[],
  slotTargets: ReturnType<typeof getSlotTargetsForTheme>,
  targetMods: number
): string {
  const candidatesFormatted = formatCandidatesForPrompt(pool, slotTargets);
  const baselineFormatted = baseline
    .map((b) => `- ${b.slug}: ${b.reason}`)
    .join('\n');

  return `Create a ${targetMods}-mod pack for:

THEME: "${theme}"
Minecraft: ${mcVersion} | Loader: ${loader}

BASELINE MODS (already included - do not re-select):
${baselineFormatted}

CANDIDATE POOL (${pool.candidates.length} mods):
${candidatesFormatted}

INSTRUCTIONS:
1. Select mods that BEST match "${theme}" - prioritize feature-rich content mods
2. Fill each slot according to its target range
3. For exclusive slots (minimap, recipe viewer), pick exactly ONE
4. Note any compatibility concerns
5. Aim for ${targetMods} total primary mod picks

Output valid JSON only.`;
}

/**
 * Convert new multi-pick format to legacy single-pick format
 */
function convertToLegacyFormat(
  result: z.infer<typeof LLMSelectionSchema>
): LLMSelectionResult {
  const slots: Record<string, SlotPick> = {};

  for (const [slotId, slotData] of Object.entries(result.slots)) {
    if (slotData.picks.length > 0) {
      // Take first pick as the primary, rest as additional picks
      const primary = slotData.picks[0];
      slots[slotId] = {
        pick: primary.pick,
        alternates: [
          ...primary.alternates,
          ...slotData.picks.slice(1).map((p) => p.pick),
        ],
        why: primary.why,
      };

      // Add additional slots for extra picks (e.g., theme_core_content_2)
      for (let i = 1; i < slotData.picks.length; i++) {
        const extraPick = slotData.picks[i];
        slots[`${slotId}_${i + 1}`] = {
          pick: extraPick.pick,
          alternates: extraPick.alternates,
          why: extraPick.why,
        };
      }
    }
  }

  return {
    slots,
    global_notes: result.global_notes,
    avoid: result.avoid,
  };
}

/**
 * Try to extract JSON from various LLM response formats
 */
function extractJson(rawText: string): string {
  // Try code block first
  const codeBlockMatch = rawText.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (codeBlockMatch) {
    return codeBlockMatch[1].trim();
  }

  // Try to find JSON object directly
  const jsonObjectMatch = rawText.match(/\{[\s\S]*\}/);
  if (jsonObjectMatch) {
    return jsonObjectMatch[0];
  }

  return rawText.trim();
}

/**
 * Attempt to fix common JSON issues from LLM output
 */
function tryFixJson(jsonStr: string): string {
  // Remove trailing commas before } or ]
  let fixed = jsonStr.replace(/,(\s*[}\]])/g, '$1');

  // Fix unquoted keys (simple cases)
  fixed = fixed.replace(/([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)(\s*:)/g, '$1"$2"$3');

  return fixed;
}

/**
 * Convert any reasonable slot format to our expected format
 */
function normalizeSlotData(slots: Record<string, unknown>): Record<string, { picks: Array<{ pick: string; alternates: string[]; why: string }> }> {
  const normalized: Record<string, { picks: Array<{ pick: string; alternates: string[]; why: string }> }> = {};

  for (const [slotId, slotData] of Object.entries(slots)) {
    if (!slotData || typeof slotData !== 'object') continue;

    const data = slotData as Record<string, unknown>;

    // Already has picks array
    if (Array.isArray(data.picks)) {
      normalized[slotId] = {
        picks: data.picks.map((p: unknown) => {
          if (typeof p === 'string') {
            return { pick: p, alternates: [], why: '' };
          }
          const pickObj = p as Record<string, unknown>;
          return {
            pick: String(pickObj.pick || pickObj.id || pickObj.mod_id || ''),
            alternates: Array.isArray(pickObj.alternates) ? pickObj.alternates.map(String) : [],
            why: String(pickObj.why || pickObj.reason || ''),
          };
        }).filter((p) => p.pick),
      };
    }
    // Has single pick (legacy format)
    else if (data.pick || data.id || data.mod_id) {
      normalized[slotId] = {
        picks: [{
          pick: String(data.pick || data.id || data.mod_id),
          alternates: Array.isArray(data.alternates) ? data.alternates.map(String) : [],
          why: String(data.why || data.reason || ''),
        }],
      };
    }
    // Is an array directly
    else if (Array.isArray(slotData)) {
      normalized[slotId] = {
        picks: (slotData as unknown[]).map((p: unknown) => {
          if (typeof p === 'string') {
            return { pick: p, alternates: [], why: '' };
          }
          const pickObj = p as Record<string, unknown>;
          return {
            pick: String(pickObj.pick || pickObj.id || pickObj.mod_id || ''),
            alternates: Array.isArray(pickObj.alternates) ? pickObj.alternates.map(String) : [],
            why: String(pickObj.why || pickObj.reason || ''),
          };
        }).filter((p) => p.pick),
      };
    }
  }

  return normalized;
}

/**
 * Parse and validate LLM response
 */
function parseResponse(rawText: string, validIds: Set<string>): LLMSelectionResult {
  // Extract JSON from response
  let jsonStr = extractJson(rawText);

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch (e) {
    // Try to fix common JSON issues
    try {
      const fixed = tryFixJson(jsonStr);
      parsed = JSON.parse(fixed);
      console.log('[LLMSelector] Fixed JSON syntax issues');
    } catch {
      console.error('[LLMSelector] Failed to parse JSON. Raw text (first 1000 chars):');
      console.error(rawText.slice(0, 1000));
      throw new Error(`Invalid JSON response from LLM: ${e}`);
    }
  }

  // Log what we got for debugging
  const parsedObj = parsed as Record<string, unknown>;
  console.log('[LLMSelector] Parsed response keys:', Object.keys(parsedObj));
  if (parsedObj.slots) {
    console.log('[LLMSelector] Slot keys:', Object.keys(parsedObj.slots as object));
  }

  // Try new format first
  const newFormatResult = LLMSelectionSchema.safeParse(parsed);
  if (newFormatResult.success) {
    console.log('[LLMSelector] Parsed new multi-pick format');
    const converted = convertToLegacyFormat(newFormatResult.data);
    validatePicks(converted, validIds);
    return converted;
  }

  // Fall back to legacy format
  const legacyResult = LegacyLLMSelectionSchema.safeParse(parsed);
  if (legacyResult.success) {
    console.log('[LLMSelector] Parsed legacy single-pick format');
    validatePicks(legacyResult.data, validIds);
    return legacyResult.data;
  }

  // Try to normalize the slots and parse again
  if (parsedObj.slots && typeof parsedObj.slots === 'object') {
    console.log('[LLMSelector] Attempting to normalize slot format...');
    try {
      const normalizedSlots = normalizeSlotData(parsedObj.slots as Record<string, unknown>);
      const normalizedParsed = {
        slots: normalizedSlots,
        global_notes: Array.isArray(parsedObj.global_notes) ? parsedObj.global_notes : [],
        avoid: Array.isArray(parsedObj.avoid) ? parsedObj.avoid : [],
      };

      const normalizedResult = LLMSelectionSchema.safeParse(normalizedParsed);
      if (normalizedResult.success) {
        console.log('[LLMSelector] Normalized and parsed successfully');
        const converted = convertToLegacyFormat(normalizedResult.data);
        validatePicks(converted, validIds);
        return converted;
      }
    } catch (normalizeError) {
      console.error('[LLMSelector] Normalization failed:', normalizeError);
    }
  }

  // Log detailed errors for debugging
  console.error('[LLMSelector] Schema validation failed');
  console.error('[LLMSelector] New format errors:');
  if (newFormatResult.error) {
    for (const issue of newFormatResult.error.issues.slice(0, 5)) {
      console.error(`  - Path: ${issue.path.join('.')}, Message: ${issue.message}`);
    }
  }
  console.error('[LLMSelector] Legacy format errors:');
  if (legacyResult.error) {
    for (const issue of legacyResult.error.issues.slice(0, 5)) {
      console.error(`  - Path: ${issue.path.join('.')}, Message: ${issue.message}`);
    }
  }

  // Log a sample of the parsed slots for debugging
  if (parsedObj.slots && typeof parsedObj.slots === 'object') {
    const slotEntries = Object.entries(parsedObj.slots as object).slice(0, 2);
    console.error('[LLMSelector] Sample slots:', JSON.stringify(slotEntries, null, 2));
  }

  throw new Error('LLM response failed schema validation');
}

/**
 * Validate that picked IDs exist in candidates
 */
function validatePicks(result: LLMSelectionResult, validIds: Set<string>): void {
  const invalidPicks: string[] = [];

  for (const [slotId, pick] of Object.entries(result.slots)) {
    if (!validIds.has(pick.pick)) {
      console.warn(`[LLMSelector] Warning: Unknown mod "${pick.pick}" for slot "${slotId}"`);
      invalidPicks.push(pick.pick);
    }
    for (const alt of pick.alternates) {
      if (!validIds.has(alt)) {
        console.warn(`[LLMSelector] Warning: Unknown alternate "${alt}" for slot "${slotId}"`);
      }
    }
  }

  if (invalidPicks.length > 5) {
    throw new Error(`Too many invalid mod IDs in LLM response: ${invalidPicks.length}`);
  }
}

/**
 * Main mod selection function
 */
export async function selectMods(
  theme: string,
  mcVersion: string,
  loader: ModLoader,
  pool: CandidatePool
): Promise<LLMSelectionResult> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error('ANTHROPIC_API_KEY environment variable is not set');
  }

  const client = new Anthropic({ apiKey });
  const baseline = getBaseline(mcVersion, loader);
  const themeType = detectThemeType(theme);
  const slotTargets = getSlotTargetsForTheme(themeType);
  const targetMods = defaultPipelineConfig.selection.targetPrimaryMods;

  console.log(`[LLMSelector] Selecting mods for theme: "${theme}" (type: ${themeType})`);
  console.log(`[LLMSelector] Target: ${targetMods} primary mods from ${pool.candidates.length} candidates`);

  const response = await client.messages.create({
    model: LLM_MODEL,
    max_tokens: MAX_TOKENS,
    system: buildSystemPrompt(targetMods),
    messages: [
      {
        role: 'user',
        content: buildUserPrompt(theme, mcVersion, loader, pool, baseline, slotTargets, targetMods),
      },
    ],
  });

  const textContent = response.content.find((c) => c.type === 'text');
  if (!textContent || textContent.type !== 'text') {
    throw new Error('No text response from LLM');
  }

  const validIds = new Set(pool.candidates.map((c) => c.id));
  const result = parseResponse(textContent.text, validIds);

  const selectedCount = Object.keys(result.slots).length;
  console.log(`[LLMSelector] Successfully selected ${selectedCount} mods`);

  // Log selection summary
  const slotCounts: Record<string, number> = {};
  for (const slotId of Object.keys(result.slots)) {
    const baseSlot = slotId.replace(/_\d+$/, '');
    slotCounts[baseSlot] = (slotCounts[baseSlot] || 0) + 1;
  }
  console.log('[LLMSelector] Selection by slot:', slotCounts);

  return result;
}

/**
 * Fallback deterministic selection if LLM fails
 */
export function fallbackSelection(
  pool: CandidatePool,
  targetMods: number
): LLMSelectionResult {
  console.log('[LLMSelector] Using fallback deterministic selection');

  const slots: Record<string, SlotPick> = {};
  const selectedIds = new Set<string>();
  let count = 0;

  // Select from each slot based on download count
  for (const slot of slotDefinitions) {
    const candidates = pool.bySlot[slot.id] || [];
    if (candidates.length === 0) continue;

    // Sort by downloads
    const sorted = [...candidates].sort((a, b) => b.downloads - a.downloads);

    // Select top candidates
    const maxForSlot = Math.min(slot.maxPicks, Math.ceil(targetMods / slotDefinitions.length));

    for (const candidate of sorted) {
      if (count >= targetMods) break;
      if (selectedIds.has(candidate.id)) continue;

      const slotKey = count === 0 ? slot.id : `${slot.id}_${count + 1}`;
      slots[slotKey] = {
        pick: candidate.id,
        alternates: sorted
          .filter((c) => c.id !== candidate.id && !selectedIds.has(c.id))
          .slice(0, 2)
          .map((c) => c.id),
        why: `Top ${slot.name} mod by downloads (fallback selection)`,
      };

      selectedIds.add(candidate.id);
      count++;

      if (Object.values(slots).filter((s) => s.pick.startsWith(slot.id)).length >= maxForSlot) {
        break;
      }
    }
  }

  return {
    slots,
    global_notes: ['Fallback selection used due to LLM failure'],
    avoid: [],
  };
}
