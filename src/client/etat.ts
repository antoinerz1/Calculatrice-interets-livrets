import { dateValide, type Methode } from '../lib/calcul';
import { LIVRETS, PREMIERE_ANNEE, anneeAParis, type Livret } from '../lib/livrets';

export type TypeOperation = 'versement' | 'retrait';
export interface LigneOperation { type: TypeOperation; date: string; montant: string }
export interface LigneTaux { depuis: string; taux: string }
export interface Etat {
  livret: Livret;
  mode: 'quinzaine' | 'operations';
  methode: Methode;
  annee: number;
  /** Texte saisi, par clé `AAAA-index`. */
  soldes: Record<string, string>;
  /** Solde au 1er janvier, par année. */
  soldesInitiaux: Record<string, string>;
  operations: LigneOperation[];
  /** Intérêts lus sur les relevés, en centimes : ils servent à vérifier le calcul. */
  interetsReels: Record<string, number>;
  tauxManuels: LigneTaux[];
  /** Période couverte par les relevés importés. */
  releves: { debut: string; fin: string } | null;
}

export const ANNEE_EN_COURS = anneeAParis();

export const etatVide = (): Etat => ({
  livret: 'livret-a', mode: 'quinzaine', methode: '24e', annee: ANNEE_EN_COURS, soldes: {}, soldesInitiaux: {},
  operations: [], interetsReels: {}, tauxManuels: [{ depuis: '', taux: '' }], releves: null,
});

const MAX_OPERATIONS = 2000;
const objet = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const liste = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max) : []);
const texte = (v: unknown) => (typeof v === 'string' ? v.slice(0, 30) : '');
const date = (v: unknown) => (typeof v === 'string' && dateValide(v) ? v : '');
const anneeConnue = (a: number) => Number.isInteger(a) && a >= PREMIERE_ANNEE && a <= ANNEE_EN_COURS;

function filtrer<T>(source: unknown, cleValide: (cle: string) => boolean, lire: (v: unknown) => T | null): Record<string, T> {
  const r: Record<string, T> = {};
  for (const [cle, v] of Object.entries(objet(source))) {
    const lu = cleValide(cle) ? lire(v) : null;
    if (lu !== null) r[cle] = lu;
  }
  return r;
}
const texteOuRien = (v: unknown) => texte(v).trim() || null;

/** Remet au propre une saisie venue du stockage ou d'un lien : rien n'est tenu pour acquis. */
export function nettoyer(source: unknown): Etat {
  const s = objet(source);
  const vide = etatVide();
  const { debut, fin } = objet(s.releves);
  const taux = liste(s.tauxManuels, 50).map((l) => ({ depuis: date(objet(l).depuis), taux: texte(objet(l).taux) }));
  return {
    livret: s.livret === 'manuel' || (typeof s.livret === 'string' && Object.hasOwn(LIVRETS, s.livret)) ? (s.livret as Livret) : vide.livret,
    mode: s.mode === 'operations' ? 'operations' : 'quinzaine',
    methode: s.methode === 'jours' ? 'jours' : '24e',
    annee: anneeConnue(s.annee as number) ? (s.annee as number) : vide.annee,
    soldes: filtrer(s.soldes, (c) => /^\d{4}-(\d|1\d|2[0-3])$/.test(c) && anneeConnue(Number(c.slice(0, 4))), texteOuRien),
    soldesInitiaux: filtrer(s.soldesInitiaux, (c) => /^\d{4}$/.test(c) && anneeConnue(Number(c)), texteOuRien),
    operations: liste(s.operations, MAX_OPERATIONS).map((o) => ({ type: objet(o).type === 'retrait' ? 'retrait' : 'versement', date: date(objet(o).date), montant: texte(objet(o).montant) })),
    interetsReels: filtrer(s.interetsReels, (c) => /^\d{4}$/.test(c), (v) => (Number.isSafeInteger(v) ? (v as number) : null)),
    tauxManuels: taux.length ? taux : vide.tauxManuels,
    releves: date(debut) && date(fin) ? { debut: date(debut), fin: date(fin) } : null,
  };
}

export const estVide = (e: Etat) =>
  !Object.keys(e.soldes).length && !Object.keys(e.soldesInitiaux).length && !e.operations.some((o) => o.date || o.montant.trim());

/** Deux saisies identiques, quels que soient l'année ou l'onglet affichés. */
export function memeSaisie(a: Etat, b: Etat) {
  const trier = (r: Record<string, unknown>) => Object.entries(r).sort(([x], [y]) => x.localeCompare(y));
  const contenu = (e: Etat) => JSON.stringify([e.livret, trier(e.soldes), trier(e.soldesInitiaux), e.operations, trier(e.interetsReels), e.livret === 'manuel' && e.tauxManuels]);
  return contenu(a) === contenu(b);
}
