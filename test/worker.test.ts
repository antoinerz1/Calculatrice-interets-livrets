import { expect, it } from 'vitest';

// Chemin non littéral : le Worker a ses propres types (src/worker/tsconfig.json).
const chemin = '../src/worker/index';
const { default: worker } = await import(/* @vite-ignore */ chemin);
const demander = (adresse: string): Promise<Response> => worker.fetch(new Request(adresse), {}, {});

it('écrit le domaine demandé dans le plan du site, hors du cache partagé', async () => {
  for (const origine of ['https://a.example', 'https://b.example']) {
    for (const fichier of ['sitemap.xml', 'robots.txt']) {
      const r = await demander(`${origine}/${fichier}`);
      expect(r.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
      const adresses = (await r.text()).match(/https:\/\/[a-z]\.example/g)!;
      expect(new Set(adresses)).toEqual(new Set([origine]));
    }
  }
});
it('redirige sans dépendre du domaine, et passe en https', async () => {
  for (const [de, vers] of [['https://a.example/index.html', '/'], ['https://a.example/en/', '/en'], ['https://a.example/en.html', '/en'],
    ['http://a.example/en?x=1', 'https://a.example/en?x=1']] as const) {
    const r = await demander(de);
    expect([r.status, r.headers.get('Location')]).toEqual([301, vers]);
    expect(r.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
  }
});
