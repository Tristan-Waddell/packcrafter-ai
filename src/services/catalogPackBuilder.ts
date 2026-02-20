import * as fs from 'fs';
import * as path from 'path';
import archiver from 'archiver';
import { CatalogMod, ModLoader, PackManifest, PackReport, ResolvedMod } from '../types';

interface CatalogPackBuildResult {
  mrpackPath: string;
  reportPath: string;
  report: PackReport;
}

function sanitizePackName(theme: string, mcVersion: string): string {
  const safeTheme = theme.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
  const suffix = Math.random().toString(36).slice(2, 8);
  return `packcrafterai_${safeTheme}_${mcVersion}_${suffix}`;
}

export function buildManifestFromCatalog(
  packName: string,
  theme: string,
  mcVersion: string,
  loader: ModLoader,
  loaderVersion: string,
  mods: CatalogMod[]
): PackManifest {
  return {
    formatVersion: 1,
    game: 'minecraft',
    versionId: packName,
    name: `PackCrafter: ${theme}`,
    summary: `AI-generated mod pack based on theme: "${theme}"`,
    files: mods
      .filter((mod) => !!mod.file)
      .map((mod) => ({
        path: `mods/${mod.file!.filename}`,
        hashes: {
          sha512: mod.file!.hashes.sha512,
          sha1: mod.file!.hashes.sha1,
        },
        downloads: [mod.file!.url],
        fileSize: mod.file!.size,
      })),
    dependencies: {
      minecraft: mcVersion,
      ...(loader === 'fabric' ? { 'fabric-loader': loaderVersion } : { forge: loaderVersion }),
    },
  };
}

function toResolvedMods(mods: CatalogMod[]): ResolvedMod[] {
  return mods
    .filter((mod) => !!mod.file)
    .map((mod) => ({
      projectId: mod.projectId,
      versionId: mod.id,
      slug: mod.slug,
      title: mod.title,
      file: {
        url: mod.file!.url,
        filename: mod.file!.filename,
        sha512: mod.file!.hashes.sha512 || mod.file!.hashes.sha1 || '',
        size: mod.file!.size,
      },
      slot: mod.dependencies.length > 0 ? 'dependency' : 'primary',
      isBaseline: false,
      isDependency: mod.dependencies.length > 0,
    }));
}

export async function buildCatalogPack(
  theme: string,
  mcVersion: string,
  loader: ModLoader,
  loaderVersion: string,
  mods: CatalogMod[],
  outputDir: string
): Promise<CatalogPackBuildResult> {
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const packName = sanitizePackName(theme, mcVersion);
  const manifest = buildManifestFromCatalog(packName, theme, mcVersion, loader, loaderVersion, mods);
  const report: PackReport = {
    packName,
    theme,
    mcVersion,
    loader,
    generatedAt: new Date().toISOString(),
    mods: toResolvedMods(mods),
    llmSelection: { slots: {}, global_notes: ['Deterministic pipeline selection'], avoid: [] },
    conflicts: [],
    warnings: [],
  };

  const mrpackPath = path.join(outputDir, `${packName}.mrpack`);
  const reportPath = path.join(outputDir, `${packName}-report.json`);

  await new Promise<void>((resolve, reject) => {
    const out = fs.createWriteStream(mrpackPath);
    const archive = archiver('zip', { zlib: { level: 9 } });
    out.on('close', resolve);
    archive.on('error', reject);
    archive.pipe(out);
    archive.append(JSON.stringify(manifest, null, 2), { name: 'modrinth.index.json' });
    archive.finalize();
  });

  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

  return { mrpackPath, reportPath, report };
}
