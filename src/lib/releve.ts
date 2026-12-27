/**
 * Lecture d'un relevé de livret à partir du texte positionné d'un PDF.
 * Tout se passe dans le navigateur : ce module ne reçoit que des mots et leurs coordonnées.
 *
 * Il ne connaît aucune banque en particulier. Il s'appuie sur ce que les relevés ont en commun :
 * un solde de départ, des lignes qui commencent par une date, des colonnes Débit et Crédit,
 * un solde final. Le contrôle « départ + opérations = arrivée » valide la lecture.
 */
import { dateValide } from './calcul';
import { lireMontant } from './montants';
import type { Livret } from './livrets';

export interface Mot {
  texte: string;
  x: number;
  /** Bord droit : les montants sont alignés à droite sous leur colonne. */
  droite: number;
  y: number;
  page: number;
}

export interface OperationReleve {
  date: string;
  libelle: string;
  montant: number;
  /** Renseigné pour les intérêts annuels et leurs prélèvements : année concernée. */
  interetsAnnee?: number;
  /** Vrai si le sens (débit ou crédit) n'a pas pu être lu avec certitude. */
  sensIncertain?: boolean;
}

export interface Releve {
  /** `manuel` : Livret Jeune, dont chaque banque fixe le taux. */
  livret: Livret | null;
  /** IBAN, pour ne pas mélanger deux comptes. */
  compte: string | null;
  soldePrecedent: { date: string | null; montant: number } | null;
  nouveauSolde: { date: string | null; montant: number } | null;
  operations: OperationReleve[];
  /** Ancien solde + opérations = nouveau solde. `null` si un des soldes manque. */
  equilibre: boolean | null;
}

const MONTANT = /^[+-]?\s*(?:\d{1,3}(?:[ .\u00a0\u202f]\d{3})+|\d+),\d{2}(?:\s*[€¤])?$/;
const DEBUT_DATE = /^\s*(\d{2})[/.](\d{2})(?:[/.](\d{4}|\d{2}))?(?![\d/.])/;
const INTERETS = /\bINTER(ETS?\b|\.?\s?BRUTS?\b)/;
const PRELEVEMENTS = /\bPRELEVEMENTS?\s+(FISCAUX|SOCIAUX|LIBERATOIRES?|FORFAITAIRES?)\b|\bCSG\b/;
const MOIS = ['JANVIER', 'FEVRIER', 'MARS', 'AVRIL', 'MAI', 'JUIN', 'JUILLET', 'AOUT', 'SEPTEMBRE', 'OCTOBRE', 'NOVEMBRE', 'DECEMBRE'];

const sansAccent = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const estMontant = (m: Mot) => MONTANT.test(m.texte.trim());
const iso = (a: string, m: string, j: string) => {
  const date = `${a.length === 2 ? '20' + a : a}-${m}-${j}`;
  return dateValide(date) ? date : null;
};

function lireDate(s: string): string | null {
  const m = /(\d{2})[/.](\d{2})[/.](\d{4}|\d{2})(?!\d)/.exec(s);
  return m && iso(m[3]!, m[2]!, m[1]!);
}

/** « du 28 septembre 2022 au 15 octobre 2022 » ou « du 01/10/2026 au 30/11/2026 ». */
function lirePeriode(texte: string): { debut: string; fin: string } | null {
  const jour = String.raw`(\d{2}[/.]\d{2}[/.]\d{2,4}|\d{1,2}(?:ER)? [A-Z]+ \d{4})`;
  const m = new RegExp(String.raw`\bDU ${jour} AU ${jour}`).exec(texte);
  if (!m) return null;
  const [debut, fin] = [m[1]!, m[2]!].map((s) => {
    const l = /^(\d{1,2})(?:ER)? ([A-Z]+) (\d{4})$/.exec(s);
    return l ? iso(l[3]!, String(MOIS.indexOf(l[2]!) + 1).padStart(2, '0'), l[1]!.padStart(2, '0')) : lireDate(s);
  });
  return debut && fin ? { debut, fin } : null;
}

function regrouperLignes(mots: Mot[]): Mot[][] {
  const lignes: Mot[][] = [];
  const tries = [...mots].filter((m) => m.texte.trim()).sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);
  for (const mot of tries) {
    const ligne = lignes.at(-1);
    if (ligne && ligne[0]!.page === mot.page && Math.abs(ligne[0]!.y - mot.y) <= 2) ligne.push(mot);
    else lignes.push([mot]);
  }
  return lignes.map((l) => l.sort((a, b) => a.x - b.x));
}

/** Premier livret cité : les mentions légales du bas de page en citent souvent d'autres. */
function detecterLivret(texte: string): Livret | null {
  const motifs: [Livret, RegExp][] = [
    ['ldds', /\bLDDS?\b|LIVRET (DE )?DEV(ELOPPEMENT|\.)? DURABLE/],
    ['lep', /\bLEP\b|LIVRET D.EPARGNE POPULAIRE/],
    // « Livret Bleu » : le Livret A du Crédit Mutuel.
    ['livret-a', /\bLIVRET (A|BLEU)\b/],
    ['manuel', /\bLIVRET \S*\s?JEUNE\b/],
  ];
  const trouves = motifs.map(([livret, motif]) => ({ livret, place: texte.search(motif) })).filter((t) => t.place >= 0);
  return trouves.sort((a, b) => a.place - b.place)[0]?.livret ?? null;
}

export function lireReleve(mots: Mot[]): Releve {
  const lignes = regrouperLignes(mots).map((mots) => {
    const texte = mots.map((m) => m.texte.trim()).join(' ').replace(/\s+/g, ' ');
    return { mots, texte, maj: sansAccent(texte), page: mots[0]!.page, y: mots[0]!.y };
  });
  const tout = lignes.map((l) => l.maj).join('\n');
  const releve: Releve = {
    livret: detecterLivret(tout),
    compte: /\bFR\d{2}(?: ?[0-9A-Z]){23}\b/.exec(tout)?.[0].replace(/ /g, '') ?? null,
    soldePrecedent: null,
    nouveauSolde: null,
    operations: [],
    equilibre: null,
  };
  const colonne = (ligne: Mot[], motif: RegExp) => ligne.find((m) => motif.test(sansAccent(m.texte.trim())))?.droite ?? null;
  const estEntete = (ligne: Mot[]) => colonne(ligne, /^DEBITS?\b/) !== null && colonne(ligne, /^CREDITS?\b/) !== null;
  const avecEntete = lignes.some((l) => estEntete(l.mots));

  /** Montant imprimé seul, un peu plus haut ou plus bas que le mot « Solde ». */
  const montantVoisin = (i: number): Mot | undefined =>
    [lignes[i - 1], lignes[i + 1]].find((v) => v && v.page === lignes[i]!.page && Math.abs(v.y - lignes[i]!.y) <= 8 && v.mots.length === 1 && estMontant(v.mots[0]!))?.mots[0];

  let debit: number | null = null;
  let credit: number | null = null;
  let colonneSolde: number | null = null;
  /** Solde après la dernière ligne lue : il donne le sens de l'opération suivante. */
  let courant: number | null = null;
  let suite: OperationReleve | null = null;
  let finEntete = lignes.length;
  /** Jours et mois des opérations imprimées sans année. */
  const sansAnnee = new Map<OperationReleve, [mois: string, jour: string]>();

  lignes.forEach(({ mots: ligne, texte, maj }, i) => {
    if (estEntete(ligne)) {
      debit = colonne(ligne, /^DEBITS?\b/);
      credit = colonne(ligne, /^CREDITS?\b/);
      colonneSolde = colonne(ligne, /^SOLDE\b/);
      suite = null;
      return;
    }

    const montants = ligne.filter(estMontant);
    let motMontant = montants.at(-1);
    let motSolde: Mot | undefined;
    if (motMontant && montants.length > 1) {
      // Certains relevés répètent le solde du compte après chaque opération.
      const dernier = motMontant;
      const avant = montants.at(-2)!;
      const proche = (c: number | null) => (c === null ? Infinity : Math.abs(dernier.droite - c));
      const suitLeSolde = courant !== null && Math.abs(lireMontant(dernier.texte)! - courant) === Math.abs(lireMontant(avant.texte)!);
      if (suitLeSolde || proche(colonneSolde) < Math.min(proche(debit), proche(credit))) [motMontant, motSolde] = [avant, dernier];
    }
    const montant = motMontant ? lireMontant(motMontant.texte) : null;

    const debut = DEBUT_DATE.exec(ligne[0]!.texte);
    if (debut && motMontant && montant && (debit !== null || !avecEntete)) {
      const libelle = ligne
        .filter((m) => m !== motMontant && m !== motSolde && !/^\s*\d{2}[/.]\d{2}([/.]\d{2,4})?\s*$/.test(m.texte))
        .map((m) => m.texte.trim())
        .join(' ');
      if (!/^(ANCIEN |NOUVEAU |VOTRE )*SOLDE\b/.test(sansAccent(libelle))) {
        let valeur = Math.abs(montant);
        let sensIncertain = false;
        const solde: number | null = motSolde ? lireMontant(motSolde.texte) : null;
        if (solde !== null && courant !== null && Math.abs(solde - courant) === valeur) valeur = solde - courant;
        else if (/^\s*[-−–]/.test(motMontant.texte)) valeur = -valeur;
        else if (debit !== null && credit !== null) {
          if (Math.abs(motMontant.droite - debit) < Math.abs(motMontant.droite - credit)) valeur = -valeur;
        } else sensIncertain = !/^\s*\+/.test(motMontant.texte);
        courant = solde ?? (courant === null ? null : courant + valeur);
        suite = { date: debut[3] ? (iso(debut[3], debut[2]!, debut[1]!) ?? '') : '', libelle, montant: valeur, ...(sensIncertain && { sensIncertain }) };
        if (!debut[3]) sansAnnee.set(suite, [debut[2]!, debut[1]!]);
        releve.operations.push(suite);
        finEntete = Math.min(finEntete, i);
        return;
      }
    }

    if (/\bSOLDE\b/.test(maj)) {
      suite = null;
      const lu = motMontant ?? montantVoisin(i);
      if (!lu) return;
      const solde = { date: lireDate(texte), montant: lireMontant(lu.texte)! };
      const nouveau = /NOUVEAU|FINAL/.test(maj);
      // « Solde créditeur au … » sert parfois pour les deux : le premier, avant toute opération, est l'ancien.
      const ancien = /PRECEDENT|ANCIEN|INITIAL/.test(maj) || (!nouveau && /\bSOLDE (CREDITEUR |DEBITEUR )?AU\b/.test(maj) && !releve.soldePrecedent && !releve.operations.length);
      if (ancien) {
        releve.soldePrecedent ??= solde;
        courant ??= solde.montant;
      } else if (nouveau || /\bSOLDE (CREDITEUR |DEBITEUR )?AU\b/.test(maj)) releve.nouveauSolde = solde;
      return;
    }
    if (/\bTOTA(L|UX)\b/.test(maj)) suite = null;
    else if (suite && !motMontant && texte.length < 90) suite.libelle += ` ${texte}`;
    else suite = null;
  });

  // Dates manquantes : la période du relevé les donne.
  const { soldePrecedent: ancien, nouveauSolde: nouveau } = releve;
  const periode = lirePeriode(lignes.slice(0, finEntete).map((l) => l.maj).join('\n'));
  if (nouveau) nouveau.date ??= periode?.fin ?? null;
  const fin = nouveau?.date ?? periode?.fin;
  const depuis = ancien?.date ?? periode?.debut;
  for (const [op, [mois, jour]] of sansAnnee) {
    const reference = fin ?? depuis;
    if (!reference) continue;
    const annee = Number(reference.slice(0, 4));
    const decalage = fin ? (`${mois}-${jour}` > fin.slice(5) ? -1 : 0) : `${mois}-${jour}` < reference.slice(5) ? 1 : 0;
    op.date = iso(String(annee + decalage), mois, jour) ?? '';
  }
  releve.operations = releve.operations.filter((op) => op.date);
  // Solde de départ sans date : il précède la première opération.
  if (ancien) ancien.date ??= periode?.debut ?? releve.operations.map((op) => op.date).sort()[0] ?? null;

  for (const op of releve.operations) {
    const libelle = sansAccent(op.libelle);
    if (op.montant <= 0 || !INTERETS.test(libelle)) continue;
    // « DU 01/01/2025 AU 31/12/2025 » : l'année concernée est celle de la fin de période.
    const date = lireDate(/AU\s+(\d{2}[/.]\d{2}[/.]\d{4})/.exec(libelle)?.[1] ?? '') ?? lireDate(libelle);
    const citee = /\bINTERETS?\s+(20\d{2})\b/.exec(libelle)?.[1];
    const [annee, mois] = op.date.split('-').map(Number) as [number, number];
    op.interetsAnnee = date ? Number(date.slice(0, 4)) : citee ? Number(citee) : mois <= 2 ? annee - 1 : annee;
    // Les prélèvements fiscaux et sociaux du même jour portent sur ces intérêts.
    for (const p of releve.operations) if (p.montant < 0 && p.date === op.date && PRELEVEMENTS.test(sansAccent(p.libelle))) p.interetsAnnee = op.interetsAnnee;
  }
  if (ancien && nouveau) releve.equilibre = releve.operations.reduce((s, op) => s + op.montant, ancien.montant) === nouveau.montant;
  return releve;
}

export interface Historique {
  livret: Livret | null;
  /** Solde au 1er janvier de chaque année couverte, intérêts de l'année précédente compris. */
  soldesInitiaux: Record<number, number>;
  /** Période couverte par les relevés. */
  debut: string;
  fin: string;
  /** Versements et retraits, sans les intérêts. */
  operations: OperationReleve[];
  /** Intérêts versés par la banque, avant prélèvements, par année. */
  interets: Record<number, number>;
  /** Relevés manquants : la différence est ajoutée comme une opération, à la date de reprise. */
  trous: { debut: string; fin: string; ecart: number }[];
}

/** Vrai si les relevés viennent de comptes différents : les assembler n'aurait pas de sens. */
export function comptesDifferents(releves: Releve[]): boolean {
  const distincts = (valeurs: (string | null)[]) => new Set(valeurs.filter(Boolean)).size > 1;
  return distincts(releves.map((r) => r.compte)) || distincts(releves.map((r) => r.livret));
}

/** Assemble plusieurs relevés d'un même livret. Renvoie `null` si aucun n'indique d'ancien solde. */
export function assembler(releves: Releve[], libelleTrou = 'Mouvements inconnus (relevé manquant)'): Historique | null {
  const vus = new Set<string>();
  const suite = releves
    .flatMap((r) => {
      if (!r.soldePrecedent?.date) return [];
      const cle = JSON.stringify([r.soldePrecedent, r.nouveauSolde]);
      if (vus.has(cle)) return [];
      vus.add(cle);
      const debut = r.soldePrecedent.date;
      const fin = r.nouveauSolde?.date ?? r.operations.map((op) => op.date).sort().at(-1) ?? debut;
      const total = r.operations.reduce((s, op) => s + op.montant, r.soldePrecedent.montant);
      return [{ r, debut, fin, depart: r.soldePrecedent.montant, arrivee: r.nouveauSolde?.montant ?? total }];
    })
    .sort((a, b) => a.debut.localeCompare(b.debut));
  const premier = suite[0];
  if (!premier) return null;

  const trous: Historique['trous'] = [];
  const toutes: OperationReleve[] = [];
  suite.forEach((s, i) => {
    const avant = suite[i - 1];
    if (avant && avant.arrivee !== s.depart) {
      const ecart = s.depart - avant.arrivee;
      trous.push({ debut: avant.fin, fin: s.debut, ecart });
      toutes.push({ date: s.debut, libelle: libelleTrou, montant: ecart });
    }
    toutes.push(...s.r.operations);
  });
  toutes.sort((a, b) => a.date.localeCompare(b.date));

  const annee = Number(premier.debut.slice(0, 4));
  const depart = premier.debut.endsWith('-12-31') ? annee + 1 : annee;
  const fin = suite.map((s) => s.fin).sort().at(-1)!;
  const derniere = Math.max(depart, Number([fin, ...toutes.map((op) => op.date)].sort().at(-1)!.slice(0, 4)));
  const soldesInitiaux: Record<number, number> = {};
  for (let a = depart; a <= derniere; a++) {
    // Les intérêts d'une année font partie du capital au 1er janvier suivant, même versés quelques jours après.
    soldesInitiaux[a] = toutes.filter((op) => op.date < `${a}-01-01` || (op.interetsAnnee ?? a) < a).reduce((s, op) => s + op.montant, premier.depart);
  }
  const interets: Record<number, number> = {};
  for (const op of toutes) if (op.interetsAnnee !== undefined && op.interetsAnnee >= depart && op.montant > 0) interets[op.interetsAnnee] = (interets[op.interetsAnnee] ?? 0) + op.montant;
  return {
    livret: suite.find((s) => s.r.livret)?.r.livret ?? null,
    soldesInitiaux, debut: premier.debut, fin, interets, trous,
    operations: toutes.filter((op) => op.interetsAnnee === undefined && op.date >= `${depart}-01-01`),
  };
}
