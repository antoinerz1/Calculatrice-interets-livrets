import ExcelJS from 'exceljs';
import { joursDeLAnnee } from '../lib/calcul';
import { t } from './langue';
import type { Rapport } from './rapport';

/** Couleurs d'Excel : vert des en-têtes, vert clair des lignes alternées, quadrillage. */
const VERT = 'FF217346';
const VERT_CLAIR = 'FFE2EFDA';
const LIGNE = 'FFA9D08E';
const GRIS = 'FF595959';
const EUROS = t.formatEuros;
const DATE = t.formatDate;

const fond = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const filet = { bottom: { style: 'thin', color: { argb: LIGNE } } } as const;
const total = { top: { style: 'thin', color: { argb: VERT } }, bottom: { style: 'double', color: { argb: VERT } } } as const;
/** Minuit UTC : Excel affiche le bon jour quel que soit le fuseau. */
const jour = (iso: string) => new Date(`${iso}T00:00:00Z`);

type Colonne = { nom: string; format?: string; droite?: boolean };

export async function creerExcel(r: Rapport): Promise<Blob> {
  const { annee, lignes, interets, soldeInitial, mouvements } = r.resultat;
  const joursAnnee = joursDeLAnnee(annee);
  const classeur = new ExcelJS.Workbook();
  classeur.creator = t.outil;
  classeur.created = new Date();
  // Les montants viennent des formules : Excel les recalcule à l'ouverture.
  classeur.calcProperties.fullCalcOnLoad = true;

  const ecrire = (f: ExcelJS.Worksheet, adresse: string, value: ExcelJS.CellValue, font: Partial<ExcelJS.Font> = {}, reste: Partial<ExcelJS.Style> = {}) => {
    const c = f.getCell(adresse);
    c.value = value;
    c.style = { ...reste, font: { name: 'Calibri', size: 11, ...font } };
  };
  /** Vrai tableau Excel (filtres, tri) aux couleurs du tableur. */
  const tableau = (f: ExcelJS.Worksheet, nom: string, ligne: number, colonnes: Colonne[], rows: ExcelJS.CellValue[][]) => {
    f.addTable({
      name: nom, ref: `A${ligne}`, headerRow: true, style: { showRowStripes: false },
      columns: colonnes.map((c) => ({ name: c.nom, filterButton: true })), rows,
    });
    colonnes.forEach((c, i) => {
      f.getCell(ligne, i + 1).style = { font: { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } }, fill: fond(VERT), alignment: { horizontal: 'left', vertical: 'middle' } };
      rows.forEach((_, n) => {
        f.getCell(ligne + 1 + n, i + 1).style = {
          font: { name: 'Calibri', size: 11 }, border: filet, alignment: { horizontal: c.droite ? 'right' : 'left' },
          ...(c.format && { numFmt: c.format }), ...(n % 2 && { fill: fond(VERT_CLAIR) }),
        };
      });
    });
    f.getRow(ligne).height = 20;
  };

  // Résumé, puis tableau des quinzaines
  const ENTETE = r.interetsBanque === null ? 10 : 11;
  const PREMIERE = ENTETE + 1;
  const DERNIERE = ENTETE + 24;
  const TOTAL = DERNIERE + 1;
  const resume: [string, ExcelJS.CellValue, string?][] = [
    [t.colLivret, r.livret],
    [t.methode, t.methodes[r.methode]],
    [t.debutAnnee, soldeInitial / 100, EUROS],
    [t.versementsRetraits, mouvements / 100, EUROS],
    [t.interetsAnnee, { formula: `F${TOTAL}`, result: interets / 100 }, EUROS],
    [t.finAnnee, { formula: 'D5+D6+D7', result: r.resultat.soldeFinal / 100 }, EUROS],
    ...(r.interetsBanque === null ? [] : [[t.interetsBanque, r.interetsBanque / 100, EUROS] as [string, ExcelJS.CellValue, string]]),
  ];

  const feuille = classeur.addWorksheet(t.interets(annee), {
    properties: { tabColor: { argb: VERT } },
    views: [{ state: 'frozen', ySplit: ENTETE }],
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1 },
  });
  feuille.columns = [{ width: 14 }, { width: 14 }, { width: 11 }, { width: 18 }, { width: 11 }, { width: 27 }];
  ecrire(feuille, 'A1', t.titreInterets(annee, r.estimation), { size: 16, bold: true, color: { argb: VERT } });
  resume.forEach(([nom, valeur, format], i) => {
    const n = 3 + i;
    const calcule = nom === t.interetsAnnee;
    ecrire(feuille, `A${n}`, nom, { bold: calcule });
    ecrire(feuille, `D${n}`, valeur, { bold: calcule }, { alignment: { horizontal: 'right' }, ...(format && { numFmt: format }) });
    for (let c = 1; c <= 4; c++) feuille.getCell(n, c).border = filet;
  });

  tableau(feuille, t.tableQuinzaines, ENTETE, [
    { nom: t.colDu, format: DATE }, { nom: t.colAu, format: DATE }, { nom: t.colJours, droite: true }, { nom: t.colSolde, format: EUROS, droite: true },
    { nom: t.colTaux, format: t.formatTaux, droite: true }, { nom: t.colInterets, format: EUROS, droite: true },
  ], lignes.map((l, i) => {
    const n = PREMIERE + i;
    const formula = r.methode === '24e' ? `D${n}*E${n}/24` : `ROUND(D${n}*E${n}*C${n}/${joursAnnee},2)`;
    return [jour(l.debut), jour(l.fin), l.jours, l.base / 100, l.taux / 100, { formula, result: l.interets / 100 }];
  }));
  feuille.addConditionalFormatting({
    ref: `F${PREMIERE}:F${DERNIERE}`,
    // Barres de données vertes d'Excel. Échelle élargie : la plus longue s'arrête avant les montants.
    rules: [{ type: 'dataBar', priority: 1, cfvo: [{ type: 'num', value: 0 }, { type: 'formula', value: `MAX($F$${PREMIERE}:$F$${DERNIERE})*1.7` as unknown as number }], color: { argb: 'FF63C384' } } as ExcelJS.DataBarRuleType],
  });
  for (let c = 1; c <= 6; c++) feuille.getCell(TOTAL, c).border = total;
  ecrire(feuille, `A${TOTAL}`, t.total, { bold: true }, { border: total });
  ecrire(feuille, `F${TOTAL}`, { formula: `ROUND(SUM(F${PREMIERE}:F${DERNIERE}),2)`, result: interets / 100 }, { bold: true }, { border: total, numFmt: EUROS, alignment: { horizontal: 'right' } });
  ecrire(feuille, `A${TOTAL + 2}`, t.notes[r.methode](joursAnnee), { size: 9, italic: true, color: { argb: GRIS } });
  ecrire(feuille, `A${TOTAL + 3}`, t.sources, { size: 9, italic: true, color: { argb: GRIS } });

  if (r.operations?.length) {
    const f = classeur.addWorksheet(t.feuilleOperations, { views: [{ state: 'frozen', ySplit: 1 }], pageSetup: { paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    f.columns = [{ width: 14 }, { width: 15 }, { width: 16 }];
    tableau(f, t.tableOperations, 1, [{ nom: t.colDate, format: DATE }, { nom: t.colOperation }, { nom: t.colMontant, format: EUROS, droite: true }],
      r.operations.map((op) => [jour(op.date), op.montant < 0 ? t.retrait : t.versement, op.montant / 100]));
    const fin = r.operations.length + 2;
    ecrire(f, `A${fin}`, t.total, { bold: true }, { border: total });
    f.getCell(`B${fin}`).border = total;
    ecrire(f, `C${fin}`, { formula: `SUM(C2:C${fin - 1})`, result: r.operations.reduce((s, o) => s + o.montant, 0) / 100 }, { bold: true }, { border: total, numFmt: EUROS, alignment: { horizontal: 'right' } });
  }

  const octets = await classeur.xlsx.writeBuffer();
  return new Blob([octets as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
