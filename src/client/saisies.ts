/** Saisies nommées, gardées dans ce navigateur. */
import { t } from './langue';
import { estVide, memeSaisie, nettoyer, type Etat } from './etat';

export interface Saisie { nom: string; date: string; etat: Etat }

const CLE = 'calculatrice-livrets-saisies';

export function listerSaisies(): Saisie[] {
  try {
    const lu: unknown = JSON.parse(localStorage.getItem(CLE) ?? '[]');
    if (!Array.isArray(lu)) return [];
    return lu.filter((s) => typeof s?.nom === 'string' && s.nom).map((s) => ({ nom: s.nom, date: String(s.date ?? ''), etat: nettoyer(s.etat) }));
  } catch {
    return [];
  }
}

/** Lève une erreur si le navigateur refuse le stockage. */
const ecrire = (saisies: Saisie[]) => localStorage.setItem(CLE, JSON.stringify(saisies));

/** Enregistre sous ce nom, en remplaçant la saisie du même nom. */
export function enregistrerSous(nom: string, etat: Etat) {
  ecrire([{ nom, date: new Date().toISOString(), etat: structuredClone(etat) }, ...listerSaisies().filter((s) => s.nom !== nom)]);
}
/** Garde la date et la place dans la liste. Renvoie `false` si une autre saisie porte déjà ce nom. */
export function renommerSaisie(ancien: string, nouveau: string): boolean {
  const saisies = listerSaisies();
  if (ancien !== nouveau && saisies.some((s) => s.nom === nouveau)) return false;
  ecrire(saisies.map((s) => (s.nom === ancien ? { ...s, nom: nouveau } : s)));
  return true;
}
export const supprimerSaisie = (nom: string) => ecrire(listerSaisies().filter((s) => s.nom !== nom));

/** Avant de remplacer la saisie en cours : la garde si elle n'est enregistrée nulle part. Renvoie son nom. */
export function mettreDeCote(etat: Etat): string | null {
  const saisies = listerSaisies();
  if (estVide(etat) || saisies.some((s) => memeSaisie(s.etat, etat))) return null;
  const base = t.saisieDu(new Date());
  let nom = base;
  for (let i = 2; saisies.some((s) => s.nom === nom); i++) nom = `${base} (${i})`;
  enregistrerSous(nom, etat);
  return nom;
}
