/**
 * analyze-logs.ts
 *
 * Parses Minecraft launch logs and crash reports from failed modpack tests,
 * identifies the mod(s) responsible for each failure, and automatically
 * updates src/config/denylist.json with new entries.
 *
 * Usage:
 *   npx ts-node --transpile-only scripts/analyze-logs.ts \
 *     --logsDir <path-to-logs> \
 *     --packsDir <path-to-generated-packs> \
 *     --resultsFile <path-to-results.json>
 */

import * as fs from 'fs';
import * as path from 'path';

// ─── CLI Args ────────────────────────────────────────────────────────────────

interface CliArgs {
  logsDir: string;
  packsDir: string;
  resultsFile: string;
}

function parseArgs(): CliArgs {
  const args = process.argv.slice(2);
  const getFlag = (flag: string): string => {
    const eqArg = args.find(a => a.startsWith(`${flag}=`));
    if (eqArg) return eqArg.slice(flag.length + 1);
    const idx = args.indexOf(flag);
    return idx !== -1 && args[idx + 1] ? args[idx + 1] : '';
  };

  return {
    logsDir: getFlag('--logsDir'),
    packsDir: getFlag('--packsDir'),
    resultsFile: getFlag('--resultsFile'),
  };
}

// ─── Types ───────────────────────────────────────────────────────────────────

interface TestResult {
  PackFile: string;
  InstanceName: string | null;
  Result: string;
  FailureReason: string;
}

interface ResultsFile {
  iteration: number;
  results: TestResult[];
}

interface DenylistEntry {
  slug: string;
  reason: string;
}

interface VersionDenyEntry {
  project: string;
  versionPrefix: string;
  reason: string;
}

interface Denylist {
  projects: DenylistEntry[];
  versions: VersionDenyEntry[];
}

interface ReportMod {
  slug: string;
  title: string;
  projectId: string;
  file: { filename: string; url: string } | null;
  isDependency: boolean;
  isBaseline: boolean;
}

interface PackReport {
  packName: string;
  theme: string;
  mods: ReportMod[];
}

interface IdentifiedIssue {
  slug: string;
  modId?: string;
  reason: string;
  confidence: 'high' | 'medium' | 'low';
  source: string; // which log file
  packFile?: string; // which pack this issue came from
}

// ─── Error Pattern Matchers ──────────────────────────────────────────────────

/**
 * Each matcher returns an array of identified issues from a log file.
 * The patterns are ordered by specificity — most specific first.
 */

function matchNoClassDefFound(logContent: string, modsInPack: ReportMod[]): IdentifiedIssue[] {
  const issues: IdentifiedIssue[] = [];
  const pattern = /java\.lang\.NoClassDefFoundError:\s*(\S+)/g;
  let match;

  while ((match = pattern.exec(logContent)) !== null) {
    const missingClass = match[1].replace(/\//g, '.');

    // Try to identify which mod requires the missing class
    // Look for "Caused by" context near this error
    const contextStart = Math.max(0, match.index - 2000);
    const context = logContent.slice(contextStart, match.index + 500);

    // Extract mod ID from stack traces like "at com.modauthor.modname.ClassName"
    const modPackageMatch = context.match(/at\s+([\w.]+)\.([\w$]+)\(/);
    const callingPackage = modPackageMatch ? modPackageMatch[1] : '';

    // Try to match the calling package to a known mod
    for (const mod of modsInPack) {
      const slug = mod.slug.toLowerCase().replace(/[-_]/g, '');
      if (callingPackage.toLowerCase().includes(slug)) {
        issues.push({
          slug: mod.slug,
          reason: `NoClassDefFoundError: ${missingClass} — mod requires a class that is missing at runtime`,
          confidence: 'high',
          source: '',
        });
        break;
      }
    }

    // If no mod matched, report the missing class generically
    if (issues.length === 0 || issues[issues.length - 1].reason !== `NoClassDefFoundError: ${missingClass} — mod requires a class that is missing at runtime`) {
      issues.push({
        slug: '_unknown_',
        reason: `NoClassDefFoundError: ${missingClass} — unable to identify responsible mod`,
        confidence: 'low',
        source: '',
      });
    }
  }

  return issues;
}

function matchMixinFailure(logContent: string, _modsInPack: ReportMod[]): IdentifiedIssue[] {
  const issues: IdentifiedIssue[] = [];

  // Pattern: "Mixin apply for mod <modid> failed"
  const mixinPattern = /Mixin apply for mod (\S+) failed/g;
  let match;
  while ((match = mixinPattern.exec(logContent)) !== null) {
    issues.push({
      slug: match[1],
      modId: match[1],
      reason: `Mixin apply failed for mod ${match[1]} — likely incompatible mixin targets or conflicts`,
      confidence: 'high',
      source: '',
    });
  }

  // Pattern: "InjectionError: Critical injection failure" with mod context
  const injectionPattern = /InjectionError: Critical injection failure.*?mod[:\s]+['"]?(\w+)/gi;
  while ((match = injectionPattern.exec(logContent)) !== null) {
    issues.push({
      slug: match[1],
      modId: match[1],
      reason: `Critical mixin injection failure — @Redirect or @Inject conflict`,
      confidence: 'high',
      source: '',
    });
  }

  return issues;
}

function matchFabricLoaderConstraint(logContent: string, _modsInPack: ReportMod[]): IdentifiedIssue[] {
  const issues: IdentifiedIssue[] = [];

  // Strip surrounding quotes from captured mod IDs
  const stripQuotes = (s: string) => s.replace(/^['"]|['"]$/g, '');

  // Pattern: "Mod <id> requires {<dep> @ [version]}" or "Incompatibilities found!"
  const reqPattern = /Mod\s+(\S+)\s+requires\s+\{?(\S+)\s*@\s*([^}]+)\}?/g;
  let match;
  while ((match = reqPattern.exec(logContent)) !== null) {
    const slug = stripQuotes(match[1]);
    issues.push({
      slug,
      modId: slug,
      reason: `Requires ${stripQuotes(match[2])} @ ${match[3].trim()} — dependency version constraint failure`,
      confidence: 'high',
      source: '',
    });
  }

  // Pattern: "- Mod <id> <version> is incompatible with ..."
  const incompatPattern = /Mod\s+(\S+)[\s\S]*?is incompatible with\s+(\S+)/g;
  while ((match = incompatPattern.exec(logContent)) !== null) {
    const slug = stripQuotes(match[1]);
    issues.push({
      slug,
      modId: slug,
      reason: `Declared incompatible with ${stripQuotes(match[2])}`,
      confidence: 'high',
      source: '',
    });
  }

  return issues;
}

function matchJavaVersionIssue(logContent: string, _modsInPack: ReportMod[]): IdentifiedIssue[] {
  const issues: IdentifiedIssue[] = [];

  // Pattern: "class file version 65.0" (Java 21) or UnsupportedClassVersionError
  const javaPattern = /UnsupportedClassVersionError.*?(\S+\.jar|[\w.]+)\s/g;
  let match;
  while ((match = javaPattern.exec(logContent)) !== null) {
    issues.push({
      slug: match[1].replace('.jar', ''),
      reason: `Requires Java 21+ at runtime (class file version 65.0); crashes on Java 17`,
      confidence: 'high',
      source: '',
    });
  }

  return issues;
}

function matchParseError(logContent: string, modsInPack: ReportMod[]): IdentifiedIssue[] {
  const issues: IdentifiedIssue[] = [];

  // Pattern: "ParseMetadataException" with jar name
  const parsePattern = /ParseMetadataException.*?(\S+\.jar)/g;
  let match;
  while ((match = parsePattern.exec(logContent)) !== null) {
    const jarName = match[1];
    const mod = modsInPack.find(m => m.file?.filename === jarName);
    issues.push({
      slug: mod?.slug || jarName.replace('.jar', ''),
      reason: `Malformed mod metadata (ParseMetadataException) — broken fabric.mod.json or similar`,
      confidence: 'high',
      source: '',
    });
  }

  return issues;
}

function matchForgeLoadingError(logContent: string, _modsInPack: ReportMod[]): IdentifiedIssue[] {
  const issues: IdentifiedIssue[] = [];

  // Pattern: "Mod <id> has failed to load correctly" (Forge)
  const forgePattern = /Mod\s+(\S+)\s+has failed to load correctly/g;
  let match;
  while ((match = forgePattern.exec(logContent)) !== null) {
    issues.push({
      slug: match[1],
      modId: match[1],
      reason: `Forge: mod failed to load correctly`,
      confidence: 'high',
      source: '',
    });
  }

  // Pattern: "ModLoadingException" with mod context
  const mlePattern = /ModLoadingException.*?mod[:\s]+(\w+)/gi;
  while ((match = mlePattern.exec(logContent)) !== null) {
    issues.push({
      slug: match[1],
      modId: match[1],
      reason: `Forge: ModLoadingException during mod initialization`,
      confidence: 'high',
      source: '',
    });
  }

  return issues;
}

/**
 * Parse Fabric Loader's FormattedException output — the #1 crash pattern.
 * Matches lines like:
 *   - Mod 'Modern Netty' (mnet) 1.1.1-release requires version 21 or later of 'OpenJDK 64-Bit Server VM' (java), but only the wrong version is present: 17!
 *   - Mod 'Darkside Of Anur' (darkside) 1.2.5 requires version 0.3.5-1.20.1-fabric or later of entityjs, which is missing!
 *   - Mod 'Archon' (archon) 0.7.31 requires version 0.11.0+1.20.1 or later of mod 'Spell Power Attribute' (spell_power), but only the wrong version is present: 0.10.1+1.20.1!
 */
function matchFormattedException(logContent: string, _modsInPack: ReportMod[]): IdentifiedIssue[] {
  const issues: IdentifiedIssue[] = [];

  // Check if this is a FormattedException crash
  if (!logContent.includes('FormattedException') && !logContent.includes('Incompatible mods found')) {
    return issues;
  }

  // Pattern: "Mod '<name>' (<modId>) <version> requires version <ver> or later of '<dep>' (<depId>), but only the wrong version is present: <actual>!"
  const wrongVersionPattern = /Mod\s+'[^']+'\s+\(([^)]+)\)\s+\S+\s+requires\s+version\s+\S+\s+or later of.*?\(([^)]+)\),\s+but only the wrong version/g;
  let match;
  while ((match = wrongVersionPattern.exec(logContent)) !== null) {
    const modId = match[1];
    const depId = match[2];
    // Skip java version issues — handled by matchJavaVersionIssue
    if (depId === 'java') continue;
    issues.push({
      slug: modId,
      modId: modId,
      reason: `Fabric version constraint failure: requires newer ${depId} than available for 1.20.1`,
      confidence: 'high',
      source: '',
    });
  }

  // Pattern: "Mod '<name>' (<modId>) <version> requires version <ver> or later of <dep>, which is missing!"
  const missingDepPattern = /Mod\s+'[^']+'\s+\(([^)]+)\)\s+\S+\s+requires\s+version\s+\S+\s+or later of\s+(\S+),\s+which is missing/g;
  while ((match = missingDepPattern.exec(logContent)) !== null) {
    const modId = match[1];
    const missingDep = match[2];
    issues.push({
      slug: modId,
      modId: modId,
      reason: `Missing required dependency: ${missingDep} not available`,
      confidence: 'high',
      source: '',
    });
  }

  // Pattern: requires version X of (exact version, not "or later")
  const exactVersionPattern = /Mod\s+'[^']+'\s+\(([^)]+)\)\s+\S+\s+requires\s+version\s+\S+\s+of\s+mod\s+'[^']+'\s+\(([^)]+)\),\s+but only the wrong/g;
  while ((match = exactVersionPattern.exec(logContent)) !== null) {
    const modId = match[1];
    const depId = match[2];
    if (depId === 'java' || depId === 'minecraft') continue;
    issues.push({
      slug: modId,
      modId: modId,
      reason: `Fabric exact version constraint failure: requires specific ${depId} version not available`,
      confidence: 'high',
      source: '',
    });
  }

  // Pattern: requires version X of Minecraft but wrong version present
  const mcVersionPattern = /Mod\s+'[^']+'\s+\(([^)]+)\)\s+\S+\s+requires\s+version\s+(\S+)\s+or later of\s+'Minecraft'/g;
  while ((match = mcVersionPattern.exec(logContent)) !== null) {
    const modId = match[1];
    const requiredMc = match[2];
    issues.push({
      slug: modId,
      modId: modId,
      reason: `Requires Minecraft ${requiredMc}+ but pack targets 1.20.1 — wrong game version`,
      confidence: 'high',
      source: '',
    });
  }

  // Pattern: requires Java 21+
  const java21Pattern = /Mod\s+'[^']+'\s+\(([^)]+)\)\s+\S+\s+requires\s+version\s+21\s+or later of\s+'OpenJDK/g;
  while ((match = java21Pattern.exec(logContent)) !== null) {
    const modId = match[1];
    issues.push({
      slug: modId,
      modId: modId,
      reason: `Requires Java 21+ at runtime but instance uses Java 17`,
      confidence: 'high',
      source: '',
    });
  }

  // Pattern: requires Fabric Loader version range that excludes current
  const loaderPattern = /Mod\s+'[^']+'\s+\(([^)]+)\)\s+\S+\s+requires\s+any version between.*?of.*?'Fabric Loader'/g;
  while ((match = loaderPattern.exec(logContent)) !== null) {
    const modId = match[1];
    issues.push({
      slug: modId,
      modId: modId,
      reason: `Requires incompatible Fabric Loader version range`,
      confidence: 'high',
      source: '',
    });
  }

  return issues;
}

/**
 * Catch generic "Exception in mod init" patterns that other matchers might miss.
 * This specifically looks for stack traces that mention a mod's package/class.
 */
function matchGenericModCrash(logContent: string, modsInPack: ReportMod[]): IdentifiedIssue[] {
  const issues: IdentifiedIssue[] = [];

  // Pattern: "Exception caught during firing event" or "Error loading mod" with mod reference
  const patterns = [
    /Exception caught during firing event.*?mod[:\s]+['"]?(\w[\w-]*)['"]?/gi,
    /Error loading class.*?(\w[\w.]+)\s/g,
    /AbstractMethodError.*?(\w[\w.]+)\.\w+\(/g,
    /LinkageError.*?(\w[\w.]+)/g,
    /NoSuchMethodError.*?(\w[\w.]+)\.\w+/g,
    /NoSuchFieldError.*?(\w[\w.]+)\.\w+/g,
  ];

  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(logContent)) !== null) {
      const identifier = match[1];
      // Try to match to a known mod
      for (const mod of modsInPack) {
        const slug = mod.slug.toLowerCase().replace(/[-_]/g, '');
        if (identifier.toLowerCase().replace(/[-_.]/g, '').includes(slug)) {
          issues.push({
            slug: mod.slug,
            reason: `Runtime error: ${match[0].slice(0, 120)} — mod crashes during initialization`,
            confidence: 'medium',
            source: '',
          });
          break;
        }
      }
    }
  }

  return issues;
}

/**
 * Catch mods that crash because their config or assets fail to load
 */
function matchConfigOrAssetCrash(logContent: string, modsInPack: ReportMod[]): IdentifiedIssue[] {
  const issues: IdentifiedIssue[] = [];

  // Pattern: errors referencing mod jar filenames directly
  for (const mod of modsInPack) {
    if (!mod.file?.filename) continue;
    const jarName = mod.file.filename;
    // Look for the jar name in error contexts
    const jarEscaped = jarName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const errorPattern = new RegExp(`(?:Exception|Error|FATAL|SEVERE).*?${jarEscaped}`, 'gi');
    if (errorPattern.test(logContent)) {
      issues.push({
        slug: mod.slug,
        reason: `Crash referencing ${jarName} — mod jar directly involved in an error`,
        confidence: 'medium',
        source: '',
      });
    }
  }

  return issues;
}

function matchDownloadFailure(logContent: string, modsInPack: ReportMod[]): IdentifiedIssue[] {
  const issues: IdentifiedIssue[] = [];

  // Pattern: download failure / 404 for a mod file
  const dlPattern = /(Failed to download|404|Could not find).*?([\w\-]+\.jar)/gi;
  let match;
  while ((match = dlPattern.exec(logContent)) !== null) {
    const jarName = match[2];
    const mod = modsInPack.find(m => m.file?.filename?.includes(jarName.replace('.jar', '')));
    issues.push({
      slug: mod?.slug || jarName.replace('.jar', ''),
      reason: `Download failure — mod file unavailable or 404`,
      confidence: 'high',
      source: '',
    });
  }

  return issues;
}

// ─── Core Analysis ───────────────────────────────────────────────────────────

function loadPackReport(packsDir: string, packFileName: string): PackReport | null {
  // The .mrpack corresponds to a report JSON in the same directory tree
  // Report filename pattern: <packname>-report.json
  const reportName = packFileName.replace('.mrpack', '-report.json');

  // Search recursively
  const findReport = (dir: string): string | null => {
    if (!fs.existsSync(dir)) return null;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        const found = findReport(fullPath);
        if (found) return found;
      } else if (entry.name === reportName || entry.name.endsWith('-report.json')) {
        // Also try matching by pack name prefix
        const baseName = packFileName.replace('.mrpack', '');
        if (entry.name.startsWith(baseName) || entry.name === reportName) {
          return fullPath;
        }
      }
    }
    return null;
  };

  const reportPath = findReport(packsDir);
  if (!reportPath) return null;

  try {
    return JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  } catch {
    return null;
  }
}

function analyzeLog(
  logPath: string,
  modsInPack: ReportMod[],
): IdentifiedIssue[] {
  const logContent = fs.readFileSync(logPath, 'utf8');
  const allIssues: IdentifiedIssue[] = [];

  const matchers = [
    matchFormattedException,
    matchNoClassDefFound,
    matchMixinFailure,
    matchFabricLoaderConstraint,
    matchJavaVersionIssue,
    matchParseError,
    matchForgeLoadingError,
    matchDownloadFailure,
    matchGenericModCrash,
    matchConfigOrAssetCrash,
  ];

  for (const matcher of matchers) {
    const issues = matcher(logContent, modsInPack);
    for (const issue of issues) {
      issue.source = path.basename(logPath);
      allIssues.push(issue);
    }
  }

  return allIssues;
}

// ─── Denylist Updater ────────────────────────────────────────────────────────

function loadDenylist(): Denylist {
  const denylistPath = path.resolve(__dirname, '..', 'src', 'config', 'denylist.json');
  return JSON.parse(fs.readFileSync(denylistPath, 'utf8'));
}

function saveDenylist(denylist: Denylist): void {
  const denylistPath = path.resolve(__dirname, '..', 'src', 'config', 'denylist.json');
  fs.writeFileSync(denylistPath, JSON.stringify(denylist, null, 2) + '\n', 'utf8');
}

function isAlreadyDenylisted(denylist: Denylist, slug: string): boolean {
  return denylist.projects.some(p => p.slug === slug);
}

function addToDenylist(denylist: Denylist, slug: string, reason: string): boolean {
  // Sanitize: strip quotes, whitespace, and other non-slug characters
  slug = slug.replace(/^['"\s]+|['"\s]+$/g, '').trim();
  if (isAlreadyDenylisted(denylist, slug)) return false;
  if (slug === '_unknown_' || !slug || slug.length < 2) return false;
  // Reject slugs that don't look like valid mod IDs
  if (!/^[\w][\w\-\.]*$/.test(slug)) return false;

  denylist.projects.push({ slug, reason });
  return true;
}

// ─── Resolve mod IDs to slugs ────────────────────────────────────────────────

function resolveModIdToSlug(modId: string, modsInPack: ReportMod[]): string {
  // Direct slug match
  const directMatch = modsInPack.find(m => m.slug === modId);
  if (directMatch) return directMatch.slug;

  // Try normalized matching (remove hyphens/underscores)
  const normalized = modId.toLowerCase().replace(/[-_]/g, '');
  const normMatch = modsInPack.find(m =>
    m.slug.toLowerCase().replace(/[-_]/g, '') === normalized
  );
  if (normMatch) return normMatch.slug;

  // Try filename matching
  const fileMatch = modsInPack.find(m =>
    m.file?.filename?.toLowerCase().includes(normalized)
  );
  if (fileMatch) return fileMatch.slug;

  // Return the mod ID itself (might be the Fabric mod ID)
  return modId;
}

// ─── Main ────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const args = parseArgs();

  if (!args.logsDir || !args.packsDir || !args.resultsFile) {
    console.error('Usage: analyze-logs.ts --logsDir <dir> --packsDir <dir> --resultsFile <file>');
    process.exit(1);
  }

  // Load test results (strip BOM if present — PowerShell's ConvertTo-Json writes UTF-8 BOM)
  const rawResults = fs.readFileSync(args.resultsFile, 'utf8').replace(/^\uFEFF/, '');
  const results: ResultsFile = JSON.parse(rawResults);
  const failedResults = results.results.filter(r => r.Result !== 'SUCCESS');

  if (failedResults.length === 0) {
    console.log('No failures to analyze!');
    process.exit(0);
  }

  console.log(`Analyzing ${failedResults.length} failed pack(s)...`);
  console.log('');

  const denylist = loadDenylist();
  const existingCount = denylist.projects.length;
  const allIssues: IdentifiedIssue[] = [];

  for (const result of failedResults) {
    const packFile = result.PackFile;
    console.log(`── ${packFile} (${result.Result}) ──`);

    // Load pack report to know which mods were included
    const report = loadPackReport(args.packsDir, packFile);
    const modsInPack = report?.mods || [];

    if (modsInPack.length === 0) {
      console.log('  ⚠ Could not find pack report — skipping detailed analysis');
      continue;
    }

    console.log(`  Mods in pack: ${modsInPack.length}`);

    // Find log files for this pack
    const logFiles: string[] = [];
    if (fs.existsSync(args.logsDir)) {
      const files = fs.readdirSync(args.logsDir);
      // Match logs by instance name or pack name
      const packBaseName = packFile.replace('.mrpack', '').replace(/[^\w\-\.]/g, '_');
      for (const f of files) {
        // Include all log files for now (instance names may not match pack names perfectly)
        if (f.endsWith('.log') || f.includes('crash-report')) {
          logFiles.push(path.join(args.logsDir, f));
        }
      }
    }

    if (logFiles.length === 0) {
      console.log('  ⚠ No log files found for this pack');
      continue;
    }

    // Analyze each log
    for (const logFile of logFiles) {
      const issues = analyzeLog(logFile, modsInPack);
      for (const issue of issues) {
        // Resolve mod ID to slug if needed
        if (issue.modId) {
          issue.slug = resolveModIdToSlug(issue.modId, modsInPack);
        }
        // Tag with pack file for cross-pack frequency analysis
        issue.packFile = packFile;
        allIssues.push(issue);
      }
    }
  }

  // ─── Deduplicate and aggregate issues ─────────────────────────────────────
  const issueMap = new Map<string, IdentifiedIssue>();
  for (const issue of allIssues) {
    const key = `${issue.slug}::${issue.reason}`;
    if (!issueMap.has(key) || issue.confidence === 'high') {
      issueMap.set(key, issue);
    }
  }

  // ─── Cross-pack frequency analysis ────────────────────────────────────────
  // Count how many DISTINCT packs each slug appears in as a failure.
  // If a mod causes issues in 2+ packs, promote medium → high confidence.
  const slugToPackSet = new Map<string, Set<string>>();
  for (const issue of allIssues) {
    if (issue.slug === '_unknown_' || !issue.slug) continue;
    if (!slugToPackSet.has(issue.slug)) {
      slugToPackSet.set(issue.slug, new Set());
    }
    if (issue.packFile) {
      slugToPackSet.get(issue.slug)!.add(issue.packFile);
    }
  }

  console.log('');
  console.log('── Cross-Pack Frequency Analysis ──');
  for (const [slug, packs] of slugToPackSet) {
    if (packs.size >= 2) {
      console.log(`  🔥 "${slug}" failed in ${packs.size} packs — promoting to high confidence`);
    }
  }

  // ─── Update denylist ──────────────────────────────────────────────────────
  // Strategy: failures CANNOT repeat
  //   - high confidence: always denylist
  //   - medium confidence: denylist if mod failed in 2+ distinct packs
  //   - low confidence: denylist if mod failed in 3+ distinct packs
  //   - _unknown_ slugs: skip (can't denylist what we can't identify)
  let addedCount = 0;
  const addedSlugs: string[] = [];

  console.log('');
  console.log('── Identified Issues ──');

  for (const [_, issue] of issueMap) {
    const confidenceIcon = issue.confidence === 'high' ? '🔴' : issue.confidence === 'medium' ? '🟡' : '⚪';
    console.log(`  ${confidenceIcon} [${issue.slug}] ${issue.reason}`);
    console.log(`     Source: ${issue.source} | Confidence: ${issue.confidence}`);

    if (issue.slug === '_unknown_' || !issue.slug || issue.slug.length < 2) continue;

    const packCount = slugToPackSet.get(issue.slug)?.size ?? 0;
    const shouldDenylist =
      issue.confidence === 'high' ||
      (issue.confidence === 'medium' && packCount >= 2) ||
      (issue.confidence === 'low' && packCount >= 3);

    if (shouldDenylist) {
      const freqNote = packCount >= 2 ? ` (failed in ${packCount} packs)` : '';
      const added = addToDenylist(
        denylist,
        issue.slug,
        `${issue.reason}${freqNote} (auto-detected iteration ${results.iteration})`
      );
      if (added) {
        addedCount++;
        addedSlugs.push(issue.slug);

        // Also try to add the internal mod ID variant
        if (issue.modId && issue.modId !== issue.slug) {
          addToDenylist(
            denylist,
            issue.modId,
            `Fabric mod ID for ${issue.slug} — ${issue.reason} (auto-detected iteration ${results.iteration})`
          );
        }
      }
    }
  }

  // ─── Fallback: if we found failures but couldn't identify ANY mods,
  //     try a brute-force approach: find mods common to all failed packs
  //     but absent from any passing packs ─────────────────────────────────────
  if (addedCount === 0 && failedResults.length > 0) {
    console.log('');
    console.log('── Fallback: Searching for mods unique to failed packs ──');

    const failedPackMods = new Map<string, Set<string>>();
    const passingPackMods = new Set<string>();

    for (const result of results.results) {
      const report = loadPackReport(args.packsDir, result.PackFile);
      if (!report?.mods) continue;

      const slugs = report.mods
        .filter(m => !m.isBaseline)
        .map(m => m.slug);

      if (result.Result === 'SUCCESS') {
        slugs.forEach(s => passingPackMods.add(s));
      } else {
        failedPackMods.set(result.PackFile, new Set(slugs));
      }
    }

    // Find mods that appear in ALL failed packs but NO passing packs
    const failedPackArrays = Array.from(failedPackMods.values());
    if (failedPackArrays.length >= 2) {
      // Find intersection of all failed packs
      let commonSlugs = new Set(failedPackArrays[0]);
      for (let i = 1; i < failedPackArrays.length; i++) {
        commonSlugs = new Set([...commonSlugs].filter(s => failedPackArrays[i].has(s)));
      }

      // Remove any that also appear in passing packs
      const suspects = [...commonSlugs].filter(s => !passingPackMods.has(s));

      for (const slug of suspects) {
        console.log(`  🎯 Suspect mod: "${slug}" — present in ALL ${failedPackArrays.length} failed packs, absent from passing packs`);
        const added = addToDenylist(
          denylist,
          slug,
          `Present in all ${failedPackArrays.length} failed packs but no passing packs — likely culprit (auto-detected iteration ${results.iteration})`
        );
        if (added) {
          addedCount++;
          addedSlugs.push(slug);
        }
      }
    }
  }

  // Save updated denylist
  if (addedCount > 0) {
    saveDenylist(denylist);
    console.log('');
    console.log(`── Denylist Updated ──`);
    console.log(`  Previous entries: ${existingCount}`);
    console.log(`  New entries:      ${addedCount}`);
    console.log(`  Total entries:    ${denylist.projects.length}`);
    console.log(`  Added slugs:     ${addedSlugs.join(', ')}`);
  } else {
    console.log('');
    console.log('⚠ No new mods could be identified for denylist.');
    console.log('  This may indicate the failures are environmental (Java version, RAM, etc.)');
    console.log('  or involve mods that the analyzer cannot pattern-match.');
    console.log('  Check the log files manually: ' + args.logsDir);
  }

  // Write analysis report
  const analysisReport = {
    iteration: results.iteration,
    analyzedAt: new Date().toISOString(),
    failedPacks: failedResults.length,
    issuesFound: issueMap.size,
    newDenylistEntries: addedCount,
    addedSlugs,
    issues: Array.from(issueMap.values()),
  };

  const reportPath = path.join(path.dirname(args.resultsFile), 'analysis-report.json');
  fs.writeFileSync(reportPath, JSON.stringify(analysisReport, null, 2), 'utf8');
  console.log(`  Analysis report: ${reportPath}`);
}

main().catch(err => {
  console.error('Fatal analyzer error:', err);
  process.exit(1);
});
