import { expect, it, vi } from 'vitest';
import { interpretTheme, planThemeSearch } from './themeInterpreter';

it('requests and validates search concepts from OpenRouter', async () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ searchQueries: ['nature magic'], desiredTraits: ['peaceful'] }) } }] }), { status: 200 }));
  const result = await interpretTheme('magical forest', { apiKey: 'test-key', fetch: fetchMock as unknown as typeof fetch });
  expect(result).toEqual({ searchQueries: ['nature magic'], desiredTraits: ['peaceful'] });
  const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  expect(JSON.parse(String(init.body)).model).toBe('openrouter/free');
  expect(JSON.parse(String(init.body)).reasoning).toEqual({ enabled: false });
});

it('retries an empty response from a reasoning model', async () => {
  const mock = vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: null } }] })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ searchQueries: ['forest magic'], desiredTraits: ['cozy'] }) } }] })));
  await expect(interpretTheme('forest', { apiKey: 'test-key', fetch: mock as typeof fetch })).resolves.toEqual({ searchQueries: ['forest magic'], desiredTraits: ['cozy'] });
  expect(mock).toHaveBeenCalledTimes(2);
});

it('reports an empty response clearly after a bounded retry', async () => {
  const mock = vi.fn(async () => new Response(JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: null } }] })));
  await expect(interpretTheme('forest', { apiKey: 'test-key', fetch: mock as unknown as typeof fetch })).rejects.toThrow('output limit');
  expect(mock).toHaveBeenCalledTimes(2);
});

it('rejects malformed and oversized plans', async () => {
  const mock = async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ searchQueries: Array(6).fill('magic'), desiredTraits: [] }) } }] }));
  await expect(interpretTheme('forest', { apiKey: 'test-key', fetch: mock as typeof fetch })).rejects.toThrow();
});

it('filters stop words from classic queries and strips filler words from AI queries', async () => {
  const classic = await planThemeSearch('cozy farming and cooking', { mode: 'classic' });
  expect(classic.queries).toEqual(['cozy farming and cooking', 'cozy', 'farming', 'cooking']);
  expect(classic.queries).not.toContain('and');

  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({ searchQueries: ['cozy farming Minecraft mods', 'cooking gameplay'], desiredTraits: ['warm'] }) } }],
  }))));
  try {
    const ai = await planThemeSearch('cozy farming and cooking', { mode: 'ai', apiKey: 'test-key' });
    expect(ai.queries).toEqual(['cozy farming and cooking', 'cozy farming', 'cooking', 'cozy', 'farming']);
  } finally {
    vi.unstubAllGlobals();
  }
});
