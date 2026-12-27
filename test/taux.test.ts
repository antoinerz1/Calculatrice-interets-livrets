import { expect, it } from 'vitest';
import { tauxDuMois } from '../src/lib/livrets';

const annee = (...connus: (number | null)[]) => Array.from({ length: 12 }, (_, i) => connus[i] ?? null);

it('garde le dernier taux connu tant que le suivant n’est pas publié', () => {
  expect(tauxDuMois({ mois: annee(1.7, 1.5), avant: 2.4 }, 0)).toBe(1.7);
  expect(tauxDuMois({ mois: annee(1.7, 1.5), avant: 2.4 }, 11)).toBe(1.5);
});
it('reprend décembre dernier quand rien n’est publié pour l’année', () => {
  expect(tauxDuMois({ mois: annee(), avant: 1.7 }, 0)).toBe(1.7);
  expect(tauxDuMois({ mois: annee(), avant: null }, 0)).toBeNull();
});
