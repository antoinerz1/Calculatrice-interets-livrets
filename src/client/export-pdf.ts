import { jsPDF } from 'jspdf';
import { joursDeLAnnee } from '../lib/calcul';
import { echelleEuros } from '../lib/echelle';
import { formaterEuros, formaterTaux, langue, t } from './langue';
import type { Rapport } from './rapport';

type Couleur = [number, number, number];
const ENCRE: Couleur = [51, 34, 44];
const GRIS: Couleur = [102, 82, 93];
const ROSE: Couleur = [179, 42, 86];
const BARRE: Couleur = [212, 102, 138];
const GLACE: Couleur = [43, 106, 146];
const CREME: Couleur = [250, 244, 235];
const TRAIT: Couleur = [226, 214, 208];

const GAUCHE = 18;
const DROITE = 192;
const BAS = 280;

/** Les polices standard d'un PDF n'ont pas les espaces fines insécables. */
const propre = (s: string) => s.replace(/[\u202f\u00a0]/g, ' ');

export async function creerPdf(r: Rapport): Promise<Blob> {
  const { annee, lignes, interets, soldeInitial, mouvements, soldeFinal } = r.resultat;
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  pdf.setProperties({ title: `${t.interets(annee)} - ${r.livret}`, creator: t.outil });
  pdf.setLanguage(langue === 'en' ? 'en-GB' : 'fr');

  const texte = (s: string, x: number, y: number, o: { taille?: number; gras?: boolean; couleur?: Couleur; align?: 'left' | 'right' | 'center' } = {}) => {
    pdf.setFont('helvetica', o.gras ? 'bold' : 'normal').setFontSize(o.taille ?? 9.5).setTextColor(...(o.couleur ?? ENCRE));
    // jsPDF ignore la vraie largeur du signe € (0,556 em) : sans correction, les montants dépassent.
    const ecart = o.align === 'right' && s.includes('€') ? ((0.556 - pdf.getStringUnitWidth('€')) * pdf.getFontSize()) / pdf.internal.scaleFactor : 0;
    pdf.text(propre(s), x - ecart, y, { align: o.align ?? 'left' });
  };
  const trait = (y: number, couleur = TRAIT, epaisseur = 0.2) => pdf.setDrawColor(...couleur).setLineWidth(epaisseur).line(GAUCHE, y, DROITE, y);

  // En-tête
  pdf.setFillColor(...CREME).rect(0, 0, 210, 66, 'F');
  texte(`${r.livret} · ${t.nomsMethodes[r.methode]}`, GAUCHE, 19, { taille: 10.5, couleur: GRIS });
  texte(t.creeLe(t.jour(new Date())), DROITE, 19, { taille: 9, couleur: GRIS, align: 'right' });
  texte(t.titreInterets(annee, r.estimation), GAUCHE, 30, { taille: 17, gras: true });
  texte(formaterEuros(interets), GAUCHE, 50, { taille: 34, gras: true, couleur: ROSE });
  const chiffres: [string, string][] = [
    [t.debutAnnee, formaterEuros(soldeInitial)],
    [t.versementsRetraits, formaterEuros(mouvements)],
    [t.finAnneeComprise, formaterEuros(soldeFinal)],
    ...(r.interetsBanque === null ? [] : [[t.interetsBanque, formaterEuros(r.interetsBanque)] as [string, string]]),
  ];
  chiffres.forEach(([nom, valeur], i) => {
    const y = 33 + i * 8.5;
    texte(nom, 158, y, { taille: 9, couleur: GRIS, align: 'right' });
    texte(valeur, DROITE, y, { taille: 11, gras: true, align: 'right' });
  });

  // Graphique
  texte(t.titreGraphique, GAUCHE, 77, { taille: 10.5, gras: true });
  const { max, graduations } = echelleEuros(Math.max(...lignes.map((l) => l.interets)), langue);
  const largeur = (s: string) => (pdf.setFont('helvetica', 'normal').getStringUnitWidth(propre(s)) * 8) / pdf.internal.scaleFactor;
  const x0 = GAUCHE + Math.max(...graduations.map((g) => largeur(g.texte)), largeur(t.axeMois), largeur(t.axeTaux)) + 3;
  const pas = (DROITE - x0) / 24;
  const [sommet, base] = [83, 109];
  const hauteur = (v: number) => (max > 0 ? (v / max) * (base - sommet) : 0);
  for (const g of graduations) {
    const yg = base - hauteur(g.valeur);
    if (g.valeur) pdf.setDrawColor(...TRAIT).setLineWidth(0.2).line(x0, yg, DROITE, yg);
    texte(g.texte, x0 - 2, yg + 1, { taille: 8, couleur: GRIS, align: 'right' });
  }
  lignes.forEach((l, i) => {
    const h = hauteur(l.interets);
    if (h > 0.1) pdf.setFillColor(...BARRE).rect(x0 + i * pas + 0.6, base - h, pas - 1.2, h, 'F');
  });
  pdf.setDrawColor(...GRIS).setLineWidth(0.25).line(x0, base, DROITE, base);
  for (let m = 0; m <= 12; m++) pdf.line(x0 + m * 2 * pas, base, x0 + m * 2 * pas, base + 1.4);
  texte(t.axeMois, x0 - 2, 113.4, { taille: 8, couleur: GRIS, align: 'right' });
  t.moisAbreges.forEach((nom, m) => texte(nom, x0 + (m * 2 + 1) * pas, 113.4, { taille: 8, couleur: GRIS, align: 'center' }));
  texte(t.axeTaux, x0 - 2, 119.4, { taille: 8, couleur: GRIS, align: 'right' });
  for (let i = 0; i < 24; ) {
    let fin = i;
    while (fin < 24 && lignes[fin]!.taux === lignes[i]!.taux) fin++;
    pdf.setDrawColor(...GLACE).setLineWidth(0.5).line(x0 + i * pas + 0.6, 115.7, x0 + fin * pas - 0.6, 115.7);
    if (fin - i > 1) texte(formaterTaux(lignes[i]!.taux), x0 + ((i + fin) / 2) * pas, 119.4, { taille: 8, gras: true, couleur: GLACE, align: 'center' });
    i = fin;
  }

  // Détail
  const colonnes = [92, 124, 152, DROITE - 2] as const;
  let y = 130;
  // Première colonne à gauche, les autres à droite, sauf le type d'opération.
  const cote = (i: number, n: number) => (i === 0 || (n === 3 && i === 1) ? 'left' : 'right');
  const entete = (noms: string[], positions: readonly number[]) => {
    pdf.setFillColor(...ROSE).rect(GAUCHE, y - 4.6, DROITE - GAUCHE, 6.8, 'F');
    noms.forEach((nom, i) => texte(nom, i ? positions[i - 1]! : GAUCHE + 2, y, { gras: true, taille: 9, couleur: [255, 255, 255], align: cote(i, noms.length) }));
    y += 6.6;
  };
  const rangee = (cellules: string[], positions: readonly number[], pair: boolean) => {
    if (pair) pdf.setFillColor(...CREME).rect(GAUCHE, y - 3.85, DROITE - GAUCHE, 5.5, 'F');
    cellules.forEach((c, i) => texte(c, i ? positions[i - 1]! : GAUCHE + 2, y, { taille: 9, align: cote(i, cellules.length) }));
    y += 5.5;
  };
  entete([t.colQuinzaine, t.colJours, t.colSolde, t.colTaux, t.colInterets], colonnes);
  lignes.forEach((l, i) =>
    rangee([t.periode(l.debut, l.fin), String(l.jours), formaterEuros(l.base), formaterTaux(l.taux), formaterEuros(l.interets)], colonnes, i % 2 === 1),
  );
  trait(y - 3.4, ROSE, 0.5);
  y += 1.6;
  texte(t.totalAnnee(annee), GAUCHE + 2, y, { gras: true, taille: 10.5 });
  texte(formaterEuros(interets), DROITE - 2, y, { gras: true, taille: 10.5, couleur: ROSE, align: 'right' });

  // Opérations, sur leurs propres pages
  if (r.operations?.length) {
    const nouvellePage = (titre: string) => {
      pdf.addPage();
      texte(titre, GAUCHE, 26, { taille: 15, gras: true });
      y = 38;
      entete([t.colDate, t.colOperation, t.colMontant], [60, DROITE - 2]);
    };
    nouvellePage(t.operationsDe(annee, false));
    r.operations.forEach((op, i) => {
      if (y > BAS - 8) nouvellePage(t.operationsDe(annee, true));
      rangee([t.date(op.date), op.montant < 0 ? t.retrait : t.versement, formaterEuros(op.montant)], [60, DROITE - 2], i % 2 === 1);
    });
  }

  const pages = pdf.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p);
    trait(BAS + 2);
    texte(t.notes[r.methode](joursDeLAnnee(annee)), GAUCHE, BAS + 6.5, { taille: 7.5, couleur: GRIS });
    texte(t.sources, GAUCHE, BAS + 10, { taille: 7.5, couleur: GRIS });
    if (pages > 1) texte(`${p} / ${pages}`, DROITE, BAS + 6.5, { taille: 8, couleur: GRIS, align: 'right' });
  }
  return pdf.output('blob');
}
