/** Langue de la page, donnée par <html lang>. Chaque langue a sa propre adresse : `/` et `/en`. */
import { formaterEuros as eurosSelon, formaterTaux as tauxSelon, lireMontant, neutraliser, type Langue } from '../lib/montants';
import { TEXTES } from './textes';

export const langue: Langue = document.documentElement.lang === 'en' ? 'en' : 'fr';
export const t = TEXTES[langue];

export const formaterEuros = (centimes: number) => eurosSelon(centimes, langue);
export const formaterTaux = (taux: number) => tauxSelon(taux, langue);

const decimales = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
/** Montant sans symbole, pour une case de saisie. */
export const texteMontant = (centimes: number) => (centimes / 100).toLocaleString(langue === 'en' ? 'en-IE' : 'fr-FR', decimales);

/*
 * L'état (et donc les liens partagés) garde des montants lisibles dans les deux langues :
 * les milliers à l'anglaise sont retirés à la saisie, et l'affichage suit la langue de la page.
 */
export const versEtat = (champ: string) => (langue === 'en' ? neutraliser(champ) : champ);
export function depuisEtat(texte: string): string {
  const autreEcriture = langue === 'en' ? /,|^\s*\d{1,3}(\.\d{3})+\s*$/.test(texte) : /\.\d{1,2}$/.test(texte.trim());
  const montant = autreEcriture ? lireMontant(texte) : null;
  return montant === null ? texte : texteMontant(montant);
}
export const tauxDepuisEtat = (texte: string) => (langue === 'en' ? texte.replace(',', '.') : texte.replace('.', ','));
