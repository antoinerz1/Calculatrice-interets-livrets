import { expect, it } from 'vitest';
import { echelleEuros } from '../src/lib/echelle';

it.each([
  [125, [0, 50, 100, 150]], [810.4, [0, 250, 500, 750, 1000]], [1625, [0, 500, 1000, 1500, 2000]], [100, [0, 25, 50, 75, 100]],
  [0.3, [0, 1]], [9, [0, 5, 10]], [123456, [0, 50000, 100000, 150000]], [0, [0]],
])('échelle pour %d centimes', (max, attendu) => {
  const e = echelleEuros(max);
  expect(e.graduations.map((g) => g.valeur)).toEqual(attendu);
  expect(e.max).toBeGreaterThanOrEqual(max);
});
it('n’affiche les centimes que s’ils servent', () => {
  const textes = (n: number) => echelleEuros(n).graduations.map((g) => g.texte.replace(/\s/g, ' '));
  expect(textes(800)).toEqual(['0 €', '2 €', '4 €', '6 €', '8 €']);
  expect(textes(125)[1]).toBe('0,50 €');
});
