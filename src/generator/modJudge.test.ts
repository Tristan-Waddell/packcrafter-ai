import { describe, expect, it, vi } from 'vitest';
import type { ModrinthCatalogCandidate } from './catalog/modrinth';
import { judgeModCandidates } from './modJudge';

function makeCandidate(slug: string, title: string, description: string, downloads = 10_000): ModrinthCatalogCandidate {
  return {
    project: {
      projectId: `proj-${slug}`,
      slug,
      title,
      description,
      categories: ['adventure'],
      downloads,
      modifiedAt: '2026-09-01T12:00:00Z',
    },
    version: {
      source: 'modrinth',
      projectId: `proj-${slug}`,
      slug,
      versionId: `ver-${slug}`,
      versionNumber: '1.0.0',
      releaseType: 'release',
      gameVersions: ['1.20.1'],
      loaders: ['fabric'],
      side: { client: 'optional', server: 'optional' },
      dependencies: [],
      file: {
        filename: `${slug}.jar`,
        url: `https://cdn.modrinth.com/${slug}.jar`,
        size: 1024,
        hashes: { sha1: 'a'.repeat(40), sha512: 'b'.repeat(128) },
      },
    },
  };
}

describe('judgeModCandidates', () => {
  it('skips cleanly when disabled or missing an API key', async () => {
    const candidates = [makeCandidate('farmers-delight', "Farmer's Delight", 'Cooking and crops')];
    const disabled = await judgeModCandidates('cozy farming', candidates, { enabled: false, apiKey: 'test-key' });
    expect(disabled.summary.mode).toBe('skipped');
    expect(disabled.judgments.size).toBe(0);

    const noKey = await judgeModCandidates('cozy farming', candidates, { enabled: true, apiKey: '' });
    expect(noKey.summary.mode).toBe('skipped');
    expect(noKey.summary.fallbackReason).toContain('OPENROUTER_API_KEY');
  });

  it('parses judgments, ignores hallucinated slugs, strips code fences, and summarizes results', async () => {
    const candidates = [
      makeCandidate('ad-astra', 'Ad Astra', 'Rockets and planets'),
      makeCandidate('serveraddressspacefix', 'ServerAddressSpaceFix', 'Fixes spaces in server addresses'),
      makeCandidate('rocket-launcher', 'Rocket Launcher', 'Shoots rockets'),
    ];
    const mockFetch = vi.fn(async () => new Response(JSON.stringify({
      choices: [{
        finish_reason: 'stop',
        message: {
          content: '```json\n' + JSON.stringify({
            judgments: [
              { slug: 'ad-astra', score: 3, reason: 'Core space exploration mod' },
              { slug: 'serveraddressspacefix', score: 0, reason: 'False keyword match on space' },
              { slug: 'rocket-launcher', score: 1, reason: 'Weapon mod, tangential to space' },
              { slug: 'hallucinated-mod', score: 3, reason: 'Not in input' },
            ],
          }) + '\n```',
        },
      }],
    }), { status: 200 }));

    const result = await judgeModCandidates('sci-fi space rockets', candidates, {
      apiKey: 'test-key',
      fetch: mockFetch as unknown as typeof fetch,
    });

    expect(result.summary).toMatchObject({
      mode: 'ai',
      evaluatedCount: 3,
      acceptedCount: 1,
      borderlineCount: 1,
      rejectedCount: 1,
    });
    expect(result.judgments.has('hallucinated-mod')).toBe(false);
    expect(result.judgments.get('ad-astra')?.score).toBe(3);
    expect(result.judgments.get('serveraddressspacefix')?.score).toBe(0);
    expect(result.summary.rejected).toEqual([{ slug: 'serveraddressspacefix', reason: 'False keyword match on space' }]);
  });

  it('falls back cleanly when OpenRouter fails or returns a degenerate all-reject judgment', async () => {
    const candidates = Array.from({ length: 12 }, (_, idx) => makeCandidate(`mod-${idx}`, `Mod ${idx}`, 'Space exploration'));
    const errorFetch = vi.fn(async () => new Response('Server Error', { status: 503 }));
    const failed = await judgeModCandidates('space', candidates, {
      apiKey: 'test-key',
      fetch: errorFetch as unknown as typeof fetch,
    });
    expect(failed.summary.mode).toBe('fallback');
    expect(failed.judgments.size).toBe(0);

    const degenerateFetch = vi.fn(async () => new Response(JSON.stringify({
      choices: [{
        finish_reason: 'stop',
        message: {
          content: JSON.stringify({
            judgments: candidates.map((item) => ({ slug: item.project.slug, score: 0, reason: 'rejected' })),
          }),
        },
      }],
    }), { status: 200 }));
    const degenerate = await judgeModCandidates('space', candidates, {
      apiKey: 'test-key',
      fetch: degenerateFetch as unknown as typeof fetch,
    });
    expect(degenerate.summary.mode).toBe('fallback');
    expect(degenerate.summary.fallbackReason).toContain('degenerate');
    expect(degenerate.judgments.size).toBe(0);
  });
});
