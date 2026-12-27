import { expect, it } from 'vitest';
import { assembler, comptesDifferents, type Releve } from '../src/lib/releve';

const releve = (d1: string, s1: number, d2: string, s2: number, operations: Releve['operations'] = []): Releve => ({
  livret: 'ldds', compte: null, soldePrecedent: { date: d1, montant: s1 }, nouveauSolde: { date: d2, montant: s2 }, operations, equilibre: true });
const a = releve('2024-06-12', 1000, '2025-01-11', 1030, [{ date: '2025-01-03', libelle: 'INTERETS', montant: 30, interetsAnnee: 2024 }]);
const b = releve('2025-01-11', 1030, '2026-01-14', 1150, [
  { date: '2025-05-02', libelle: 'VIR', montant: 100 }, { date: '2026-01-03', libelle: 'INTERETS', montant: 20, interetsAnnee: 2025 }]);

it('donne le solde au 1er janvier de chaque année et ignore les doublons', () => {
  expect(assembler([b, a, b])).toEqual({
    livret: 'ldds', debut: '2024-06-12', fin: '2026-01-14', trous: [],
    soldesInitiaux: { 2024: 1000, 2025: 1030, 2026: 1150 }, interets: { 2024: 30, 2025: 20 },
    operations: [{ date: '2025-05-02', libelle: 'VIR', montant: 100 }],
  });
});
it('comble un relevé manquant par une opération et le signale', () => {
  const h = assembler([a, releve('2025-09-30', 5030, '2025-11-30', 4880, [{ date: '2025-11-17', libelle: 'VIR', montant: -150 }])])!;
  expect(h.trous).toEqual([{ debut: '2025-01-11', fin: '2025-09-30', ecart: 4000 }]);
  expect(h.operations.map((o) => [o.date, o.montant])).toEqual([['2025-09-30', 4000], ['2025-11-17', -150]]);
});
it('refuse un relevé sans ancien solde', () => expect(assembler([{ ...a, soldePrecedent: null }])).toBe(null));
it('repère des relevés de comptes différents', () => {
  expect(comptesDifferents([a, b])).toBe(false);
  expect(comptesDifferents([{ ...a, compte: 'FR1' }, { ...b, compte: 'FR2' }])).toBe(true);
  expect(comptesDifferents([a, { ...b, livret: 'lep' }])).toBe(true);
});
