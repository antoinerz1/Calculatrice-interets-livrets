# Calculatrice d’intérêts de livrets

<p align="center">
  <a href="https://calcul-livret.014.fr"><img src="public/partage.jpg" alt="Tirelire en verre remplie de pièces, entourée de glaçons" width="600"></a>
</p>

<p align="center"><b><a href="https://calcul-livret.014.fr">calcul-livret.014.fr</a></b></p>

Calcule les intérêts d’un Livret A, d’un LDDS, d’un LEP ou d’un livret au taux de votre choix, quinzaine par quinzaine.

- **Deux langues** : français (`/`) et anglais (`/en`).
- **Une année à la fois** : du 1er janvier au 31 décembre, à partir du solde au 1er janvier.
- **Deux saisies** : le solde de chaque quinzaine (une case vide reprend la précédente) ou les opérations datées.
- **Import de relevés PDF** : lus dans le navigateur, jamais envoyés. Testé avec des relevés Société Générale, Crédit Mutuel, Banque Postale, BNP Paribas / Hello bank! et Boursorama ; d’autres modèles peuvent ne pas être reconnus.
- **Taux** : API [Webstat](https://webstat.banque-france.fr/) de la Banque de France.
- **Deux méthodes** : 1/24 du taux par quinzaine, ou jours réels sur 365 ou 366 jours.
- **Saisies nommées** : gardées dans le navigateur.
- **Partage par lien** : la saisie est compressée après le `#` du lien, que le navigateur n’envoie pas au serveur.
- **Export** : PDF et Excel (avec formules), créés dans le navigateur.

## Lancer en local

```sh
npm install
cp .dev.vars.example .dev.vars   # puis y mettre votre clé Webstat
npm run dev                      # http://localhost:8787
npm test
```

## Déployer

1. Enregistrer la clé Webstat dans Cloudflare, une seule fois : `npx wrangler secret put WEBSTAT_API_KEY`
2. Ajouter le secret `CF_TOKEN` (jeton d’API Cloudflare, modèle « Edit Cloudflare Workers ») dans les secrets GitHub Actions du dépôt.
3. Chaque push sur `main` lance les tests puis le déploiement.

## Cache des taux

`GET /api/taux/{livret-a|ldds|lep}/{année}` est mis en cache devant le Worker (`cache` dans `wrangler.jsonc`) :

| Année | Durée |
|---|---|
| Passée, 12 mois publiés | 1 an |
| En cours, ou incomplète | 1 jour |

Début janvier, tant que le taux du mois n’est pas publié, le site garde celui de décembre.

`cross_version_cache` conserve ce cache d’un déploiement à l’autre.

## Organisation

- `src/lib` : calcul, lecture des montants et des relevés (sans dépendance, testé)
- `src/worker` : API des taux, HTML, `robots.txt`, `sitemap.xml`
- `index.html`, `en.html` : la page dans chaque langue ; `src/client/textes.ts` : messages et exports
- `src/client` : interface et effet [liquidglass](https://github.com/ybouane/liquidglass)
