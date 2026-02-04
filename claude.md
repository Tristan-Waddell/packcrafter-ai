# Claude.md — LLM-Driven Mod Selection (Node/TS + Anthropic) + Light Test UI

## Project Goal
Build a web app that takes:
- Theme (free text)
- Minecraft Version (e.g. "1.20.1")
- Mod Loader ("fabric" | "forge")

The app uses Modrinth metadata + an Anthropic LLM call to interpret the theme and select a cohesive mod list (slot-based), then produces a Prism-friendly output:
- V1 output: Modrinth `.mrpack` (Prism can import and download mods automatically)
- Also output: `report.json` + `README.txt`

IMPORTANT: The LLM must **NOT** invent mods or URLs. It must select only from a provided candidate set.

---

## Tech Stack
- Node.js + TypeScript
- Express (or Fastify) for API
- Minimal frontend for testing (plain HTML + fetch, or tiny React with basic form elements)
- Anthropic API for LLM selection (Claude)

---

## Core Requirements

### Functional
1. Candidate retrieval from Modrinth:
   - Search + filter by Minecraft version + mod loader.
   - Fetch compatible versions.
2. LLM selection:
   - Interpret theme and choose mods per slot from candidates only.
   - Output strict JSON.
3. Deterministic resolver:
   - Enforced baseline mods
   - Dependency closure (required deps, recursive)
   - Conflict resolution + substitution via alternates
4. Pack builder:
   - Generate `.mrpack` referencing Modrinth downloads (no jar redistribution in V1)
   - Generate `report.json` (detailed, for debugging)
   - Generate `README.txt` (Prism import steps)

### Non-Functional (Security & Reliability)
- Do not expose API keys to the client.
- Rate-limit endpoints.
- Validate and sanitize all inputs.
- Constrain LLM output with JSON schema validation.
- Prevent SSRF / arbitrary URL fetching.
- Enforce timeouts and request budgets for external calls.
- Structured logging without secrets.

---

## V1 Design Choices
- Mod source: Modrinth only
- Output format: `.mrpack` (Prism downloads mods on import)
- LLM role: theme interpretation + re-ranking/slot filling among candidates
- Deterministic guardrails: compatibility checks, baseline enforcement, dependency resolution, conflict detection

---

## Modules to Implement

### 1) `modrinthClient.ts`
Functions:
- `searchProjects(query: string, mcVersion: string, loader: "fabric"|"forge"): Promise<Project[]>`
- `getProject(projectId: string): Promise<ProjectDetails>`
- `getCompatibleVersion(projectId: string, mcVersion: string, loader: ...): Promise<Version | null>`
- `getVersions(projectId: string): Promise<Version[]>`

Notes:
- Use Modrinth API endpoints.
- Add retries with exponential backoff for 429/5xx.
- Apply a hard timeout (e.g., 10s per outbound call).

### 2) `candidateBuilder.ts`
Build a candidate pool.
- Generate multiple queries:
  - derived from theme (keywords/synonyms)
  - slot keywords (minimap, recipe viewer, magic, tech, structures, etc.)
  - baseline-related queries (performance, shaders, config UI)
- Merge results and dedupe by projectId.
- For each project:
  - fetch compatible version
  - discard if none
- Produce compact `CandidateSummary[]` with strict size limits:
  - `id, slug, title`
  - `categories/tags`
  - `description` truncated to <= 350 chars
  - `downloads, follows`
  - `updatedAt`
  - `side` (client/server/both if available)
  - `requiredDepsCount`
  - `signals[]` (heuristic tags you add like "performance", "magic", "tech", "worldgen", "qol", "ui", "map")

Hard limits:
- Max candidates passed to LLM: 180 total
- Prefer max 20 per slot group

### 3) `slots.ts` (configurable)
Define slots and whether required:
- performance_core (required)
- shaders (required)
- ui_config (required)
- recipe_viewer
- minimap_or_map
- qol
- theme_core_content
- structures_dungeons
- mobs_bosses
- storage
- building_decor (optional)

Also define slot keywords used for pre-grouping candidates.

### 4) `baseline.json` (config)
Baseline essentials by loader and MC version range.

Fabric baseline MUST include equivalents of:
- Sodium
- Lithium
- FerriteCore
- Indium
- Iris
- Mod Menu

Forge baseline MUST include equivalents of:
- Oculus
- a modern performance renderer optimization mod (varies by version)
- FerriteCore if compatible

Do NOT hardcode in logic. Load from JSON.

### 5) `llmSelector.ts` (Anthropic)
Implement the LLM call.
Inputs:
- theme, mcVersion, loader
- candidates grouped by suggested slot (pre-group in code)
- baseline requirements (IDs if present)
- constraints (max mods, performance-first)

LLM must output strict JSON:
```json
{
  "slots": {
    "performance_core": {"pick":"<id>","alternates":["<id>","<id>"],"why":"..."},
    "...": {"pick":"<id>","alternates":[],"why":"..."}
  },
  "global_notes": ["..."],
  "avoid": [{"id":"<id>","reason":"..."}]
}
