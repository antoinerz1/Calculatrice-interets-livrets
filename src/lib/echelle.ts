import type { Langue } from './montants';

/** Échelle d'un graphique en euros, partagée par le site et le PDF. Montants en centimes. */
export interface Echelle {
  /** Valeur en haut de l'axe. */
  max: number;
  /** Graduations régulières, de 0 à `max`. */
  graduations: { valeur: number; texte: string }[];
}

/** Quatre graduations au plus au-dessus de zéro, sur des valeurs rondes. */
export function echelleEuros(plusGrand: number, langue: Langue = 'fr'): Echelle {
  const brut = Math.max(plusGrand, 0) / 4;
  const puissance = brut > 1 ? 10 ** Math.floor(Math.log10(brut)) : 1;
  const pas = [1, 2, 2.5, 5, 10].map((k) => k * puissance).find((p) => Number.isInteger(p) && p >= brut)!;
  const nombre = Math.ceil(plusGrand / pas - 1e-9);
  const decimales = pas % 100 ? 2 : 0;
  const format = new Intl.NumberFormat(langue === 'en' ? 'en-IE' : 'fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: decimales, maximumFractionDigits: decimales });
  const graduations = Array.from({ length: Math.max(nombre, 0) + 1 }, (_, i) => ({ valeur: i * pas, texte: format.format((i * pas) / 100) }));
  return { max: graduations.at(-1)!.valeur, graduations };
}
