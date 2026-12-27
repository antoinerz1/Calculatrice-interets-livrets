import { beforeEach, expect, it, vi } from 'vitest';
import { etatVide } from '../src/client/etat';

const memoire = new Map<string, string>();
vi.stubGlobal('document', { documentElement: { lang: 'fr' } });
vi.stubGlobal('localStorage', { getItem: (c: string) => memoire.get(c) ?? null, setItem: (c: string, v: string) => memoire.set(c, v) });
const { enregistrerSous, listerSaisies, renommerSaisie } = await import('../src/client/saisies');

beforeEach(() => {
  memoire.clear();
  enregistrerSous('LDDS', { ...etatVide(), livret: 'ldds' });
  enregistrerSous('Livret A', { ...etatVide(), soldes: { '2025-0': '100' } });
});
const noms = () => listerSaisies().map((s) => s.nom);

it('renomme sans toucher au contenu, à la date ni à l’ordre', () => {
  const avant = listerSaisies()[1]!;
  expect(renommerSaisie('LDDS', 'LDDS de Léa')).toBe(true);
  expect(noms()).toEqual(['Livret A', 'LDDS de Léa']);
  expect(listerSaisies()[1]).toEqual({ ...avant, nom: 'LDDS de Léa' });
});
it('refuse un nom déjà pris, accepte le même nom', () => {
  expect(renommerSaisie('LDDS', 'Livret A')).toBe(false);
  expect(renommerSaisie('LDDS', 'LDDS')).toBe(true);
  expect(noms()).toEqual(['Livret A', 'LDDS']);
});
