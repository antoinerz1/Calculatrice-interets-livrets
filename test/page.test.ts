import { describe, expect, it } from 'vitest';
import anglais from '../en.html?raw';
import francais from '../index.html?raw';
import { TEXTES } from '../src/client/textes';
import { formaterEuros, formaterTaux, lireMontant, neutraliser } from '../src/lib/montants';

/** Balises et attributs qui comptent pour le code et le style, sans les textes. */
const structure = (html: string) =>
  [...html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(\/?[a-z][a-z0-9]*)([^>]*)>/g)]
    .filter(([, nom]) => !/^\/?(sup|b)$/.test(nom!))
    .map(([, nom, attributs]) => [nom, ...[...attributs!.matchAll(/\b(id|class|name|value|for|type|hreflang|data-[a-z-]+)(?:=("[^"]*"|'[^']*'))?/g)].map((m) => m[0])].join(' '));

it('la page anglaise a la même structure que la française', () => expect(structure(anglais)).toEqual(structure(francais)));

describe('anglais', () => {
  it.each([['1,234.56', 123456], ['12,000', 1200000], ['€1,250,000', 125000000], ['1234.5', 123450], ['50,5', 5050], ['1 234,56', 123456], ['1,23,4', null]])(
    'montant %s', (s, attendu) => expect(lireMontant(neutraliser(s))).toBe(attendu));
  it('écrit les montants, taux et dates', () => {
    expect([formaterEuros(123456, 'en'), formaterEuros(-500, 'en'), formaterTaux(1.7, 'en')]).toEqual(['€1,234.56', '-€5.00', '1.70%']);
    const { en, fr } = TEXTES;
    expect([en.date('2025-07-28'), en.dateCourte('2025-02-01'), en.periode('2025-02-16', '2025-02-28')]).toEqual(['28 Jul 2025', '1 Feb', '16–28 February']);
    expect([fr.date('2025-07-28'), fr.dateCourte('2025-02-01'), fr.periode('2025-02-01', '2025-02-15')]).toEqual(['28/07/2025', '01/02', '1er au 15 février']);
  });
});
