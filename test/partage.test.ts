import { describe, expect, it } from 'vitest';
import { estVide, etatVide, memeSaisie, nettoyer, type Etat } from '../src/client/etat';
import { coder, decoder, lienContientSaisie } from '../src/client/partage';

const operations: Etat = {
  ...etatVide(), livret: 'ldds', mode: 'operations', methode: 'jours', annee: 2025, soldesInitiaux: { 2025: '1 000,50' },
  operations: [{ type: 'retrait', date: '2025-03-10', montant: '20,00' }, { type: 'versement', date: '', montant: '5' }],
  interetsReels: { 2025: 2550 }, releves: { debut: '2025-01-11', fin: '2026-01-14' },
};

describe('lien de partage', () => {
  it('redonne la même saisie', async () => {
    const lien = await coder(operations);
    expect(lien).toMatch(/^#s=[\w-]+$/);
    expect(lienContientSaisie(lien)).toBe(true);
    expect(await decoder(lien)).toEqual(operations);
  });
  it('garde les soldes et le taux manuel', async () => {
    const e: Etat = { ...etatVide(), livret: 'manuel', soldes: { '2025-0': '100', '2026-23': '5 000,00' }, tauxManuels: [{ depuis: '', taux: '2,5' }, { depuis: '2026-02-01', taux: '2' }] };
    expect(await decoder(await coder(e))).toEqual(e);
  });
  it('n’emporte pas ce qui a été saisi dans l’autre mode', async () => {
    expect((await decoder(await coder({ ...operations, soldes: { '2025-0': '999' } }))).soldes).toEqual({});
  });
  it('reste court avec 100 opérations', async () => {
    const lien = await coder({ ...operations, operations: Array.from({ length: 100 }, (_, i) => ({ type: 'versement', date: `2025-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`, montant: `${i * 37},${10 + (i % 90)}` })) });
    expect(lien.length).toBeLessThan(2000);
  });
  it('refuse un lien abîmé ou énorme', async () => {
    const lien = await coder(operations);
    await expect(decoder(lien.slice(0, -12))).rejects.toThrow();
    await expect(decoder('#s=???')).rejects.toThrow();
    await expect(decoder(await coder({ ...operations, soldesInitiaux: { 2025: '0'.repeat(400_000) } }))).rejects.toThrow('volumineux');
  });
});

describe('saisie', () => {
  it('écarte les valeurs invalides', () => {
    const e = nettoyer({ livret: 'constructor', annee: 99999, soldes: { '1500-0': '1', '2025-24': '1', '2025-1': 12, '2025-2': '3' }, operations: [{ type: 'x', date: '2025-02-31', montant: {} }, null], interetsReels: { 2025: '1' }, tauxManuels: 'x' });
    expect(e).toEqual({ ...etatVide(), soldes: { '2025-2': '3' }, operations: [{ type: 'versement', date: '', montant: '' }, { type: 'versement', date: '', montant: '' }] });
    expect(nettoyer(null)).toEqual(etatVide());
  });
  it('compare et reconnaît une saisie vide', () => {
    expect(estVide(etatVide())).toBe(true);
    expect(estVide(operations)).toBe(false);
    expect(memeSaisie(operations, { ...operations, annee: 2026, methode: '24e' })).toBe(true);
    expect(memeSaisie(operations, { ...operations, operations: [] })).toBe(false);
  });
});
