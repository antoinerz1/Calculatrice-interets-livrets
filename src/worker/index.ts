import { LIVRETS, PREMIERE_ANNEE, anneeAParis, estLivretOfficiel, tauxDuMois, type LivretOfficiel, type TauxAnnee } from '../lib/livrets';
import { formaterTaux, type Langue } from '../lib/montants';

interface Env {
  ASSETS: Fetcher;
  /** Secret : clé de l'API Webstat de la Banque de France. */
  WEBSTAT_API_KEY: string;
}

const WEBSTAT = 'https://webstat.banque-france.fr/api/explore/v2.1/catalog/datasets/observations/exports/json';
const UN_JOUR = 86_400;
const UN_AN = 31_536_000;

const SECURITE = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

/** connect-src 'self' : le navigateur lui-même empêche l'envoi d'un relevé vers un autre site. */
const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:",
  "worker-src 'self' blob:", "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ');

function json(corps: unknown, status: number, cache: string): Response {
  return Response.json(corps, { status, headers: { ...SECURITE, 'Cache-Control': cache } });
}

async function lireWebstat(livret: LivretOfficiel, annee: number, env: Env): Promise<TauxAnnee> {
  if (!env.WEBSTAT_API_KEY) throw new Error('WEBSTAT_API_KEY absente');
  const url = new URL(WEBSTAT);
  url.searchParams.set('select', 'time_period,obs_value');
  // Année en cours : décembre dernier aussi, au cas où janvier n'est pas encore publié.
  const decembre = annee === anneeAParis() ? `${annee - 1}-12` : null;
  url.searchParams.set('where', `series_key='${LIVRETS[livret].serie}' and (time_period like '${annee}*'${decembre ? ` or time_period like '${decembre}'` : ''})`);
  const appeler = () => fetch(url, { headers: { Authorization: `Apikey ${env.WEBSTAT_API_KEY}`, Accept: 'application/json' }, signal: AbortSignal.timeout(5_000) });
  // Une seconde tentative suffit à passer un accroc réseau.
  const reponse = await appeler().catch(appeler);
  if (!reponse.ok) throw new Error(`Webstat a répondu ${reponse.status}`);

  const mois: (number | null)[] = Array(12).fill(null);
  let avant: number | null = null;
  for (const o of await reponse.json<{ time_period: string; obs_value: number | null }[]>()) {
    if (typeof o.obs_value !== 'number') continue;
    const m = /^(\d{4})-(\d{2})$/.exec(o.time_period);
    if (o.time_period === decembre) avant = o.obs_value;
    else if (m && Number(m[1]) === annee) mois[Number(m[2]) - 1] = o.obs_value;
  }
  if (avant === null && mois.every((v) => v === null)) throw new Error(`Aucun taux publié pour ${annee}`);
  return { livret, annee, mois, avant };
}

async function apiTaux(url: URL, env: Env): Promise<Response> {
  const m = /^\/api\/taux\/([a-z-]+)\/(\d{4})$/.exec(url.pathname);
  const livret = m?.[1] ?? '';
  const annee = Number(m?.[2]);
  const anneeEnCours = anneeAParis();
  if (!m || !estLivretOfficiel(livret) || annee < PREMIERE_ANNEE || annee > anneeEnCours)
    return json({ erreur: 'Livret ou année inconnus.' }, 404, 'no-store');

  try {
    const taux = await lireWebstat(livret, annee, env);
    // Une année passée ne change plus : 1 an de cache, mais seulement si ses 12 mois sont publiés.
    const definitif = annee < anneeEnCours && taux.mois.every((v) => v !== null);
    return json(taux, 200, `public, max-age=${definitif ? UN_AN : UN_JOUR}, stale-if-error=${7 * UN_JOUR}`);
  } catch (e) {
    console.error('Taux indisponibles', livret, annee, e instanceof Error ? e.message : e);
    return json({ erreur: 'La Banque de France ne répond pas. Réessayez dans un instant.' }, 502, 'no-store');
  }
}

/** Dernier taux publié. Passe par l'entrée publique du Worker pour profiter du même cache. */
async function tauxActuel(livret: LivretOfficiel, langue: Langue, origine: string, ctx: ExecutionContext): Promise<string | null> {
  try {
    const exportsWorker = ctx.exports as unknown as { default: Fetcher };
    const appel = exportsWorker.default.fetch(`${origine}/api/taux/${livret}/${anneeAParis()}`);
    // Cache vide et Banque de France lente : la page part sans attendre, l'appel finit de remplir le cache.
    ctx.waitUntil(appel.catch(() => {}));
    const reponse = await Promise.race([appel, new Promise<null>((r) => setTimeout(() => r(null), 800))]);
    if (!reponse?.ok) return null;
    const moisEnCours = Number(new Intl.DateTimeFormat('en', { timeZone: 'Europe/Paris', month: 'numeric' }).format(new Date()));
    const valeur = tauxDuMois(await reponse.json<TauxAnnee>(), moisEnCours - 1);
    return valeur === null ? null : formaterTaux(valeur, langue);
  } catch {
    return null;
  }
}

/** Une adresse par langue, pour que chacune soit trouvée par les moteurs de recherche. */
const PAGES: Record<Langue, { chemin: string; fichier: string }> = { fr: { chemin: '/', fichier: '/index.html' }, en: { chemin: '/en', fichier: '/en.html' } };

async function page(langue: Langue, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const { chemin, fichier } = PAGES[langue];
  const html = await env.ASSETS.fetch(new URL(fichier, url));
  const taux = new Map<string, Promise<string | null>>(
    (Object.keys(LIVRETS) as LivretOfficiel[]).map((l) => [l, tauxActuel(l, langue, url.origin, ctx)]),
  );
  const adresse = (attribut: string, choisir: (e: Element) => string) => ({
    element(e: Element) {
      e.setAttribute(attribut, new URL(choisir(e), url.origin).href);
    },
  });
  const reponse = new HTMLRewriter()
    .on('link[rel="canonical"]', adresse('href', () => chemin))
    .on('link[hreflang]', adresse('href', (e) => PAGES[e.getAttribute('hreflang') === 'en' ? 'en' : 'fr'].chemin))
    .on('meta[property="og:url"]', adresse('content', () => chemin))
    .on('meta[property="og:image"]', adresse('content', (e) => e.getAttribute('content') ?? ''))
    .on('[data-taux-actuel]', {
      async element(e) {
        const valeur = await taux.get(e.getAttribute('data-taux-actuel') ?? '');
        if (valeur) e.setInnerContent(valeur);
      },
    })
    .transform(new Response(html.body, html));
  // Les taux écrits dans la page changent sans que le fichier change : son empreinte ne vaut plus.
  reponse.headers.delete('ETag');
  // Le HTML pointe vers des fichiers dont le nom change à chaque version : jamais de copie périmée.
  reponse.headers.set('Cache-Control', 'no-cache');
  reponse.headers.set('Cloudflare-CDN-Cache-Control', 'no-store');
  reponse.headers.set('Content-Security-Policy', CSP);
  for (const [k, v] of Object.entries(SECURITE)) reponse.headers.set(k, v);
  return reponse;
}

/**
 * Le cache placé devant le Worker ne distingue pas les noms de domaine : une réponse qui contient
 * l'adresse du site n'y entre pas, sinon elle serait resservie telle quelle sur un autre domaine.
 */
const SANS_CACHE_PARTAGE = { 'Cloudflare-CDN-Cache-Control': 'no-store' };

const texte = (corps: string, type: string) =>
  new Response(corps, { headers: { ...SECURITE, ...SANS_CACHE_PARTAGE, 'Content-Type': type, 'Cache-Control': `public, max-age=${UN_JOUR}` } });

/** Chemin relatif : la redirection reste valable sur tous les domaines. */
const rediriger = (chemin: string, status = 301) => new Response(null, { status, headers: { ...SANS_CACHE_PARTAGE, Location: chemin } });

function planDuSite(origine: string): string {
  const langues = Object.entries(PAGES).map(([langue, { chemin }]) => ({ langue, adresse: origine + chemin }));
  const liens = langues.map((l) => `<xhtml:link rel="alternate" hreflang="${l.langue}" href="${l.adresse}"/>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${langues.map((l) => `  <url><loc>${l.adresse}</loc>${liens}</url>`).join('\n')}
</urlset>
`;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });

    if (url.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(url.hostname))
      return rediriger(`https://${url.host}${url.pathname}${url.search}`);

    if (url.pathname.startsWith('/api/')) {
      // Des paramètres inutiles créeraient autant d'entrées de cache et d'appels à la Banque de France.
      if (url.search) return rediriger(url.pathname, 307);
      return apiTaux(url, env);
    }
    switch (url.pathname) {
      case '/':
        return page('fr', url, env, ctx);
      case '/en':
        return page('en', url, env, ctx);
      case '/index.html':
        return rediriger('/');
      case '/en/':
      case '/en.html':
        return rediriger('/en');
      case '/robots.txt':
        return texte(`User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${url.origin}/sitemap.xml\n`, 'text/plain; charset=utf-8');
      case '/sitemap.xml':
        return texte(planDuSite(url.origin), 'application/xml; charset=utf-8');
    }
    return new Response('Page introuvable', { status: 404, headers: { ...SECURITE, 'Content-Type': 'text/plain; charset=utf-8' } });
  },
} satisfies ExportedHandler<Env>;
