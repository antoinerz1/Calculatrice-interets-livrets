import type { Methode, Operation, ResultatAnnee } from '../lib/calcul';

/** Tout ce qu'il faut pour exporter le résultat affiché. */
export interface Rapport {
  livret: string;
  methode: Methode;
  resultat: ResultatAnnee;
  /** `null` si la saisie s'est faite par soldes. */
  operations: Operation[] | null;
  /** Intérêts lus sur le relevé, en centimes. */
  interetsBanque: number | null;
  estimation: boolean;
}
