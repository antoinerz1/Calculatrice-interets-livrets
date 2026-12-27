import { describe, expect, it } from 'vitest';
import { assembler, lireReleve, type Mot } from '../src/lib/releve';

/** Mise en page d'un relevé SG, avec des données inventées. */
const page = (lignes: [number, [number, number, string][]][]): Mot[] =>
  lignes.flatMap(([y, mots]) => mots.map(([x, droite, texte]) => ({ x, droite, texte, y, page: 1 })));
const entete: [number, [number, number, string][]] = [459, [[41, 62, 'Date'], [82, 112, 'Valeur'], [211, 311, "Nature de l'opération"], [431, 456, 'Débit'], [511, 540, 'Crédit']]];

describe('relevés', () => {
  it('lit soldes, versement, retrait et intérêts', () => {
    const r = lireReleve(page([
      [786, [[256, 522, 'LIVRET DEV DURABLE ET SOLIDAIRE - LDDS -']]],
      [754, [[435, 567, 'du 12/01/2025 au 14/01/2026']]],
      entete,
      [447, [[263, 398, 'SOLDE PRÉCÉDENT AU 11/01/2025'], [524, 560, '1.000,00']]],
      [438, [[31, 71, '03/03/2025'], [77, 117, '16/03/2025'], [124, 218, 'VIREMENT RECU'], [535, 560, '500,00']]],
      [429, [[31, 71, '04/04/2025'], [77, 117, '31/03/2025'], [124, 218, 'RETRAIT'], [435, 460, '200,00']]],
      [420, [[31, 71, '03/01/2026'], [77, 117, '31/12/2025'], [124, 218, 'INTERETS CREDITEURS'], [535, 560, '25,50']]],
      [410, [[124, 233, 'DU 01/01/2025 AU 31/12/2025']]],
      [400, [[289, 401, 'TOTAUX DES MOUVEMENTS'], [535, 560, '525,50']]],
      [393, [[272, 398, 'NOUVEAU SOLDE AU 14/01/2026'], [517, 560, '+ 1.325,50']]],
      [363, [[40, 565, "Votre Livret de Développement Durable est garanti par l'État"]]],
    ]));
    expect(r.livret).toBe('ldds');
    expect(r.soldePrecedent).toEqual({ date: '2025-01-11', montant: 100000 });
    expect(r.nouveauSolde).toEqual({ date: '2026-01-14', montant: 132550 });
    expect(r.operations.map((o) => [o.date, o.montant, o.interetsAnnee])).toEqual([
      ['2025-03-03', 50000, undefined], ['2025-04-04', -20000, undefined], ['2026-01-03', 2550, 2025]]);
    expect(r.equilibre).toBe(true);
  });
  it('lit un relevé Crédit Mutuel : solde initial sans date et colonne Solde', () => {
    const op = (y: number, date: string, valeur: string, libelle: string, montant: string, droite: number, solde: string): [number, [number, number, string][]] =>
      [y, [[62, 101, date], [111, 149, valeur], [152, 257, libelle], [droite - 25, droite, montant], [508, 539, solde]]];
    const r = lireReleve(page([
      [780.8, [[55, 368, 'Situation de votre compte LIVRET BLEU M DUPONT (EUR) au 20/09/2026']]],
      [762.6, [[432, 479, 'Solde initial :']]],
      [762.1, [[508, 539, '1000,00']]],
      [743.9, [[70, 87, 'Date'], [115, 139, 'Valeur'], [389, 408, 'Débit'], [445, 466, 'Crédit'], [503, 522, 'Solde']]],
      op(734.7, '31/12/2025', '01/01/2026', 'INTERETS 2025 LIVRET BLEU', '20,00', 482, '1020,00'),
      op(725.6, '01/02/2026', '01/02/2026', 'VIR SEPA', '-100,00', 425, '920,00'),
      op(716.5, '13/03/2026', '16/03/2026', 'VIR RECU', '80,00', 482, '1000,00'),
      [516.3, [[396, 479, 'Solde au 20/09/2026 :']]],
      [515.8, [[512, 539, '1000,00']]],
    ]));
    expect(r.livret).toBe('livret-a');
    expect(r.equilibre).toBe(true);
    expect(r.soldePrecedent).toEqual({ date: '2025-12-31', montant: 100000 });
    expect(r.operations.map((o) => [o.date, o.libelle, o.montant, o.interetsAnnee])).toEqual([
      ['2025-12-31', 'INTERETS 2025 LIVRET BLEU', 2000, 2025], ['2026-02-01', 'VIR SEPA', -10000, undefined], ['2026-03-13', 'VIR RECU', 8000, undefined]]);
    // Les intérêts de 2025 font partie du capital au 1er janvier 2026.
    expect(assembler([r])).toMatchObject({ soldesInitiaux: { 2026: 102000 }, operations: [{ montant: -10000 }, { montant: 8000 }] });
  });
  it('lit un relevé Banque Postale : dates sans année, montant décalé, mentions légales', () => {
    const r = lireReleve(page([
      [740, [[51, 252, 'Relevé de votre Livret A - n° 1']]],
      [448, [[53, 275, 'IBAN : FR10 1001 1000 2000 0000 0000 B59']]],
      [426, [[53, 162, 'Votre nouveau solde au'], [164, 216, '09/01/2025'], [478, 537, '+ 1 150,50 ¤']]],
      [356, [[53, 68, 'Date'], [89, 123, 'Opération'], [438, 468, 'Débit (¤)'], [506, 538, 'Crédit (¤)']]],
      [341, [[497, 539, '1 000,00']]],
      [336, [[249, 397, 'Solde précédent au 12/12/2024']]],
      [320, [[53, 76, '19/12'], [89, 210, 'VERSEMENT CARTE'], [511, 538, '200,50']]],
      [308, [[53, 76, '05/01'], [89, 230, 'RETRAIT CARTE'], [440, 468, '50,00']]],
      [299, [[89, 285, 'RETRAIT DAB DATE DE VALEUR 06 01 2025']]],
      [288, [[310, 397, 'Total des opérations'], [440, 468, '50,00'], [508, 539, '200,50']]],
      [258, [[256, 397, 'Nouveau solde au 09/01/2025'], [505, 539, '1 150,50']]],
      [106, [[134, 459, 'banque du développement durable, LDDS et LEP garantis']]],
    ]));
    expect(r).toMatchObject({ livret: 'livret-a', compte: 'FR1010011000200000000000B59', equilibre: true, soldePrecedent: { date: '2024-12-12', montant: 100000 }, nouveauSolde: { date: '2025-01-09', montant: 115050 } });
    expect(r.operations.map((o) => [o.date, o.montant])).toEqual([['2024-12-19', 20050], ['2025-01-05', -5000]]);
    expect(assembler([r])!.soldesInitiaux).toEqual({ 2024: 100000, 2025: 120050 });
  });
  it('lit un relevé BNP / Hello bank : deux « solde créditeur » et un virement de solde', () => {
    const r = lireReleve(page([
      [824, [[205, 249, 'RELEVE'], [252, 267, 'DE'], [270, 315, 'COMPTE'], [318, 339, 'LEP']]],
      [812, [[271, 282, 'du'], [284, 294, '15'], [296, 327, 'octobre'], [329, 349, '2022'], [352, 362, 'au'], [364, 374, '15'], [377, 403, 'janvier'], [406, 426, '2023']]],
      [555, [[31, 54, 'Date'], [316, 347, 'Valeur'], [425, 451, 'Débit'], [516, 546, 'Crédit']]],
      [535, [[74, 105, 'SOLDE'], [108, 160, 'CREDITEUR'], [163, 176, 'AU'], [178, 224, '15.10.2022'], [516, 544, '230,00']]],
      [520, [[31, 54, '18.10'], [74, 89, 'VIR'], [153, 179, 'RECU'], [320, 343, '01.11'], [516, 544, '100,00']]],
      [342, [[31, 54, '03.01'], [74, 120, 'VIREMENT'], [123, 135, 'DE'], [138, 169, 'SOLDE'], [320, 343, '01.01'], [424, 452, '330,00']]],
      [324, [[74, 104, 'TOTAL'], [424, 452, '330,00'], [518, 546, '100,00']]],
      [307, [[74, 105, 'SOLDE'], [108, 160, 'CREDITEUR'], [163, 176, 'AU'], [178, 224, '15.01.2023'], [528, 546, '0,00']]],
    ]));
    expect(r).toMatchObject({ livret: 'lep', equilibre: true, soldePrecedent: { date: '2022-10-15', montant: 23000 }, nouveauSolde: { date: '2023-01-15', montant: 0 } });
    expect(r.operations.map((o) => [o.date, o.montant])).toEqual([['2022-10-18', 10000], ['2023-01-03', -33000]]);
  });
  it('lit un relevé Boursorama : intérêts bruts, prélèvements et solde final sans date', () => {
    const r = lireReleve(page([
      [780, [[320, 473, "Compte d'épargne : Compte sur livret jeune"]]],
      [503, [[46, 87, '31/01/2026'], [266, 281, 'EUR'], [295, 401, 'du 01/01/2026 au 30/01/2026'], [426, 450, '100,00 ¤']]],
      [427, [[95, 125, 'Libellé'], [381, 410, 'Valeur'], [442, 465, 'Débit'], [506, 533, 'Crédit']]],
      [405, [[327, 368, 'SOLDE AU : '], [376, 416, '31/12/2025'], [527, 546, '1.000,00']]],
      [371, [[46, 88, '02/01/2026'], [95, 181, '*INTER.BRUTS 31/12/25'], [376, 416, '31/12/2025'], [531, 546, '20,00']]],
      [360, [[46, 88, '02/01/2026'], [95, 196, '**PRELEVEMENTS FISCAUX'], [376, 416, '31/12/2025'], [464, 480, '2,00']]],
      [348, [[46, 88, '02/01/2026'], [95, 185, 'PRELEVEMENT SOCIAUX'], [376, 416, '31/12/2025'], [464, 480, '3,00']]],
      [143.4, [[527, 546, '1.015,00']]],
      [141, [[145, 257, 'Nouveau solde en EUR :']]],
    ]));
    expect(r).toMatchObject({ livret: 'manuel', equilibre: true, soldePrecedent: { date: '2025-12-31', montant: 100000 }, nouveauSolde: { date: '2026-01-30', montant: 101500 } });
    expect(r.operations.map((o) => o.interetsAnnee)).toEqual([2025, 2025, 2025]);
    expect(assembler([r])).toMatchObject({ soldesInitiaux: { 2026: 101500 }, operations: [], interets: {} });
  });
  it('signale un relevé qui ne tombe pas juste et un sens inconnu', () => {
    const r = lireReleve(page([
      [447, [[263, 398, 'SOLDE PRECEDENT AU 11/01/2025'], [524, 560, '100,00']]],
      [435, [[31, 71, '03/03/2025'], [124, 218, 'OPERATION'], [535, 560, '50,00']]],
      [393, [[272, 398, 'NOUVEAU SOLDE AU 14/01/2026'], [517, 560, '50,00']]],
    ]));
    expect(r.equilibre).toBe(false);
    expect(r.operations[0]!.sensIncertain).toBe(true);
  });
  it('renvoie un relevé vide pour un autre document', () => {
    expect(lireReleve(page([[10, [[0, 10, 'Bonjour']]]])).operations).toEqual([]);
  });
});
