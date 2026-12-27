import { describe, expect, it } from 'vitest';
import { calculerOperations, calculerQuinzaines, dateDeValeur, dateValide, quinzaine } from '../src/lib/calcul';
import { lireMontant, lireTaux } from '../src/lib/montants';

const taux2025 = (i: number) => (i < 2 ? 3 : i < 14 ? 2.4 : 1.7);
const fixe = (t: number) => () => t;
const base = { annee: 2026, methode: '24e' as const, taux: fixe(1.5) };

describe('quinzaines', () => {
  it('découpe les mois', () => {
    expect(quinzaine(2026, 13)).toEqual({ debut: '2026-07-16', fin: '2026-07-31', jours: 16 });
    expect(quinzaine(2024, 3).fin).toBe('2024-02-29');
    expect(quinzaine(2025, 3).fin).toBe('2025-02-28');
  });
  it.each([
    ['2026-07-01', 1, 2026, 13], ['2026-07-15', 1, 2026, 13], ['2026-07-16', 1, 2026, 14], ['2026-12-20', 1, 2027, 0],
    ['2026-07-01', -1, 2026, 12], ['2026-07-15', -1, 2026, 12], ['2026-07-16', -1, 2026, 13], ['2026-12-31', -1, 2026, 23],
  ])('date de valeur %s (%i)', (date, montant, annee, index) => {
    expect(dateDeValeur({ date, montant })).toEqual({ annee, index });
  });
  it('refuse les dates impossibles', () => {
    expect(dateValide('2025-02-29')).toBe(false);
    expect(dateValide('2024-02-29')).toBe(true);
  });
});

describe('relevé réel 2025 (LDDS, 12 323,36 € toute l’année)', () => {
  const commun = { annee: 2025, taux: taux2025, soldeInitial: 1232336, operations: [] };
  it('retombe sur les 265,82 € de la banque en jours réels', () => {
    const r = calculerOperations({ ...commun, methode: 'jours' });
    expect(r.interets).toBe(26582);
    expect(r.soldeFinal).toBe(1258918);
  });
  it('donne 265,98 € au 24e', () => expect(calculerOperations({ ...commun, methode: '24e' }).interets).toBe(26598));
});
it('chaque année se calcule seule, et solde initial + mouvements + intérêts = solde final', () => {
  const r = calculerOperations({ annee: 2025, methode: 'jours', taux: fixe(2), soldeInitial: 100000, operations: [
    { date: '2024-12-01', montant: 999 }, { date: '2025-01-05', montant: -30000 }, { date: '2025-12-20', montant: 5000 }, { date: '2026-01-01', montant: 999 }] });
  expect([r.soldeInitial, r.mouvements, r.lignes[0]!.solde, r.lignes[23]!.solde]).toEqual([100000, -25000, 70000, 70000]);
  expect(r.soldeFinal).toBe(75000 + r.interets);
});
it('jours réels : une année bissextile complète rapporte le taux annuel, aux arrondis près', () => {
  const r = calculerOperations({ annee: 2024, methode: 'jours', taux: fixe(3), soldeInitial: 1200000, operations: [] });
  expect(r.lignes.reduce((s, l) => s + l.jours, 0)).toBe(366);
  expect(Math.abs(r.interets - 36000)).toBeLessThanOrEqual(12);
});

describe('opérations', () => {
  const soldes = (soldeInitial: number, ops: [string, number][]) =>
    calculerOperations({ ...base, soldeInitial, operations: ops.map(([date, montant]) => ({ date, montant })) });
  it('versement puis retrait dans la même quinzaine', () => {
    const r = soldes(5000, [['2026-07-28', 1000], ['2026-07-29', -1000]]);
    expect(r.lignes.slice(12, 15).map((l) => l.base)).toEqual([5000, 4000, 5000]);
  });
  it('un solde de valeur négatif ne rapporte rien et ne fausse pas la suite', () => {
    const r = soldes(1000, [['2026-07-25', 5000], ['2026-07-26', -5000], ['2026-07-27', 5000], ['2026-07-28', -5000]]);
    expect(r.lignes.slice(12, 15).map((l) => [l.solde, l.base])).toEqual([[1000, 1000], [-9000, 0], [1000, 1000]]);
  });
  it('une année complète rapporte exactement le taux annuel', () => {
    const r = calculerOperations({ ...base, taux: fixe(3), soldeInitial: 1200000, operations: [] });
    expect(r.interets).toBe(36000);
  });
});

describe('soldes par quinzaine', () => {
  it('une case vide reprend la précédente, y compris 0 saisi', () => {
    const r = calculerQuinzaines({ ...base, soldes: { 2: 10000, 6: 0, 8: 20000 } });
    expect(r.lignes.slice(0, 10).map((l) => l.base)).toEqual([0, 0, 10000, 10000, 10000, 10000, 0, 0, 20000, 20000]);
  });
  it('ajoute les intérêts au solde final', () => {
    const r = calculerQuinzaines({ ...base, taux: fixe(2), soldes: { 0: 100000 } });
    expect([r.soldeInitial, r.mouvements, r.interets, r.soldeFinal]).toEqual([100000, 0, 2000, 102000]);
  });
});

describe('saisie', () => {
  it.each([['12.323,36', 1232336], ['12 000', 1200000], ['12.000', 1200000], ['50', 5000], ['50,5', 5050], ['50.55', 5055], ['+ 12.589,18', 1258918], ['-10 €', -1000], ['', null], ['abc', null], ['1,234', null]])(
    'montant %s', (s, attendu) => expect(lireMontant(s)).toBe(attendu));
  it('taux', () => { expect(lireTaux('1,7 %')).toBe(1.7); expect(lireTaux('x')).toBe(null); expect(lireTaux('101')).toBe(null); });
});
