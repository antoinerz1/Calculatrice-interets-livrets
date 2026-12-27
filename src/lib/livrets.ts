/** Livrets proposés, partagés entre le Worker et l'interface. */
export const LIVRETS = {
  'livret-a': { nom: 'Livret A', plafond: 22950, serie: 'MIR1.M.FR.B.L23FRLA.D.R.A.2230U6.EUR.O' },
  ldds: { nom: 'LDDS', plafond: 12000, serie: 'MIR1.M.FR.B.L23FRLD.D.R.A.2254U6.EUR.O' },
  lep: { nom: 'LEP', plafond: 10000, serie: 'MIR1.M.FR.B.L23FRLP.H.R.A.2250U6.EUR.O' },
} as const;

export type LivretOfficiel = keyof typeof LIVRETS;
export type Livret = LivretOfficiel | 'manuel';

export const estLivretOfficiel = (v: string): v is LivretOfficiel => Object.hasOwn(LIVRETS, v);

/** Première année proposée : les séries sont complètes depuis bien avant. */
export const PREMIERE_ANNEE = 2009;

export interface TauxAnnee {
  livret: LivretOfficiel;
  annee: number;
  /** 12 valeurs en %, `null` pour un mois que la Banque de France n'a pas encore publié. */
  mois: (number | null)[];
  /** Taux de décembre de l'année précédente, pour début janvier. `null` pour une année passée. */
  avant: number | null;
}

/** Taux d'un mois (0 à 11). Pas encore publié : dernier taux connu. */
export function tauxDuMois({ mois, avant }: Pick<TauxAnnee, 'mois' | 'avant'>, m: number): number | null {
  return mois.slice(0, m + 1).findLast((v) => v !== null) ?? avant ?? mois.find((v) => v !== null) ?? null;
}

/** Année civile à Paris (le Worker tourne en UTC). */
export function anneeAParis(maintenant = new Date()): number {
  return Number(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric' }).format(maintenant));
}
