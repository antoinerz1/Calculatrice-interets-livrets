export type Langue = 'fr' | 'en';

/** Retire les séparateurs de milliers à l'anglaise (12,345.60 → 12345.60). Le reste ne change pas. */
export function neutraliser(texte: string): string {
  const s = texte.replace(/[\s\u00a0\u202f€]/g, '');
  return /^[+-]?\d{1,3}(,\d{3})+(\.\d{0,2})?$/.test(s) ? s.replace(/,/g, '') : texte;
}

/** Lit un montant saisi à la française ou à l'anglaise. Renvoie des centimes, ou `null`. */
export function lireMontant(texte: string): number | null {
  let s = texte.replace(/[\s\u00a0\u202f€¤]/g, '').replace(/[−–]/g, '-');
  if (!s) return null;
  // Séparateur de milliers « . » avec décimales « , » : 12.323,36
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  // 12.000 ou 1.250.000 : milliers, pas décimales
  else if (/^[+-]?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  if (!/^[+-]?\d+(\.\d{0,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

export function lireTaux(texte: string): number | null {
  const s = texte.replace(/[\s\u00a0\u202f%]/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return n <= 100 ? n : null;
}

const EUROS: Record<Langue, Intl.NumberFormat> = {
  fr: new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }),
  en: new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' }),
};
export const formaterEuros = (centimes: number, langue: Langue = 'fr') => EUROS[langue].format(centimes / 100);
export const formaterTaux = (taux: number, langue: Langue = 'fr') =>
  langue === 'en' ? `${taux.toFixed(2)}%` : `${taux.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;
