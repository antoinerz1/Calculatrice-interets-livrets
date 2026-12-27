/**
 * Moteur de calcul des intérêts par quinzaine.
 *
 * Règle (article R221-4 du code monétaire et financier) : un versement rapporte à partir
 * du 1er ou du 16 qui suit, un retrait cesse de rapporter à la fin de la quinzaine
 * précédente, et les intérêts s'ajoutent au capital le 31 décembre.
 *
 * Chaque année civile se calcule seule, à partir de son solde au 1er janvier.
 * Les montants sont en centimes entiers pour éviter les erreurs d'arrondi.
 */

/** `24e` : chaque quinzaine rapporte 1/24 du taux annuel. `jours` : jours réels sur 365 ou 366. */
export type Methode = '24e' | 'jours';

export interface Operation {
  /** AAAA-MM-JJ */
  date: string;
  /** Centimes. Positif : versement. Négatif : retrait. */
  montant: number;
}

export interface LigneQuinzaine {
  /** 0 à 23 */
  index: number;
  debut: string;
  fin: string;
  jours: number;
  /** Solde en date de valeur. Peut être négatif après des allers-retours. */
  solde: number;
  /** Solde qui produit des intérêts : jamais négatif. */
  base: number;
  /** Taux annuel en %. */
  taux: number;
  /** Centimes. Non arrondis avec la méthode `24e` : seul le total annuel l'est. */
  interets: number;
}

export interface ResultatAnnee {
  annee: number;
  lignes: LigneQuinzaine[];
  /** Intérêts calculés pour l'année, en centimes. */
  interets: number;
  /** Solde au 1er janvier, avant toute opération de l'année. */
  soldeInitial: number;
  /** Versements moins retraits de l'année. */
  mouvements: number;
  /** Solde au 31 décembre : solde initial + mouvements + intérêts. */
  soldeFinal: number;
}

export type TauxParQuinzaine = (index: number) => number;

const deux = (n: number) => String(n).padStart(2, '0');
export const joursDeLAnnee = (a: number) => ((a % 4 === 0 && a % 100 !== 0) || a % 400 === 0 ? 366 : 365);
export const joursDuMois = (annee: number, mois: number) => new Date(Date.UTC(annee, mois, 0)).getUTCDate();

export function quinzaine(annee: number, index: number) {
  const mois = Math.floor(index / 2) + 1;
  const premiere = index % 2 === 0;
  const dernierJour = premiere ? 15 : joursDuMois(annee, mois);
  return {
    debut: `${annee}-${deux(mois)}-${premiere ? '01' : '16'}`,
    fin: `${annee}-${deux(mois)}-${deux(dernierJour)}`,
    jours: premiere ? 15 : dernierJour - 15,
  };
}

/** Vrai si la chaîne est une date AAAA-MM-JJ qui existe. */
export function dateValide(date: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return false;
  const [a, mo, j] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return mo >= 1 && mo <= 12 && j >= 1 && j <= joursDuMois(a, mo);
}

/** Première quinzaine sur laquelle une opération a un effet. */
export function dateDeValeur({ date, montant }: Operation): { annee: number; index: number } {
  const [annee, mois, jour] = date.split('-').map(Number) as [number, number, number];
  const enCours = (mois - 1) * 2 + (jour <= 15 ? 0 : 1);
  if (montant < 0) return { annee, index: enCours };
  return enCours === 23 ? { annee: annee + 1, index: 0 } : { annee, index: enCours + 1 };
}

function calculerAnnee(annee: number, soldes: number[], taux: TauxParQuinzaine, methode: Methode) {
  const lignes = soldes.map((solde, index): LigneQuinzaine => {
    const base = Math.max(0, solde);
    const t = taux(index);
    const q = quinzaine(annee, index);
    // En jours réels, chaque quinzaine est arrondie au centime, comme sur les relevés observés.
    const interets = methode === '24e' ? (base * t) / 100 / 24 : Math.round((base * t * q.jours) / 100 / joursDeLAnnee(annee));
    return { index, ...q, solde, base, taux: t, interets };
  });
  return { lignes, interets: Math.round(lignes.reduce((s, l) => s + l.interets, 0)) };
}

interface Commun {
  annee: number;
  taux: TauxParQuinzaine;
  methode: Methode;
}

/** Calcul à partir des opérations datées. Celles des autres années sont ignorées. */
export function calculerOperations(o: Commun & { soldeInitial: number; operations: Operation[] }): ResultatAnnee {
  const operations = o.operations.filter((op) => op.date.startsWith(`${o.annee}-`));
  const effets = new Array<number>(24).fill(0);
  for (const op of operations) {
    const v = dateDeValeur(op);
    // Un versement après le 15 décembre ne rapporte qu'à partir du 1er janvier suivant.
    if (v.annee === o.annee) effets[v.index]! += op.montant;
  }
  let solde = o.soldeInitial;
  const { lignes, interets } = calculerAnnee(o.annee, effets.map((e) => (solde += e)), o.taux, o.methode);
  const mouvements = operations.reduce((s, op) => s + op.montant, 0);
  return { annee: o.annee, lignes, interets, soldeInitial: o.soldeInitial, mouvements, soldeFinal: o.soldeInitial + mouvements + interets };
}

/** Calcul à partir du solde de chaque quinzaine, de 0 à 23. Une case absente reprend la précédente. */
export function calculerQuinzaines(o: Commun & { soldes: Record<number, number> }): ResultatAnnee {
  let courant = 0;
  const soldes = Array.from({ length: 24 }, (_, i) => (courant = o.soldes[i] ?? courant));
  const { lignes, interets } = calculerAnnee(o.annee, soldes, o.taux, o.methode);
  return { annee: o.annee, lignes, interets, soldeInitial: soldes[0]!, mouvements: courant - soldes[0]!, soldeFinal: courant + interets };
}
