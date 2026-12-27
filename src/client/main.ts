import { calculerOperations, calculerQuinzaines, dateValide, type Methode, type Operation, type ResultatAnnee, type TauxParQuinzaine } from '../lib/calcul';
import { LIVRETS, PREMIERE_ANNEE, tauxDuMois, type LivretOfficiel, type TauxAnnee } from '../lib/livrets';
import { echelleEuros } from '../lib/echelle';
import { lireMontant, lireTaux } from '../lib/montants';
import { assembler, comptesDifferents, lireReleve, type Historique, type Releve } from '../lib/releve';
import { ANNEE_EN_COURS, estVide, etatVide, nettoyer, type Etat, type TypeOperation } from './etat';
import { depuisEtat, formaterEuros, formaterTaux, langue, t, tauxDepuisEtat, texteMontant, versEtat } from './langue';
import { coder, decoder, lienContientSaisie } from './partage';
import type { Rapport } from './rapport';
import { enregistrerSous, listerSaisies, mettreDeCote, renommerSaisie, supprimerSaisie } from './saisies';
import { activerVerre } from './verre';

const CLE = 'calculatrice-livrets-2';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function charger(): Etat {
  try {
    return nettoyer(JSON.parse(localStorage.getItem(CLE) ?? '{}'));
  } catch {
    return etatVide();
  }
}
let etat = charger();
function enregistrer() {
  try {
    localStorage.setItem(CLE, JSON.stringify(etat));
  } catch { /* stockage refusé : la page fonctionne sans */ }
}

function el<K extends keyof HTMLElementTagNameMap>(nom: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...enfants: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e: HTMLElementTagNameMap[K] = document.createElement(nom);
  Object.assign(e, props);
  e.append(...enfants);
  return e;
}
/** Un champ de montant est valide s'il se lit et n'est pas négatif. */
const montantValide = (champ: HTMLInputElement) => (lireMontant(versEtat(champ.value)) ?? -1) >= 0;

// ── Taux ────────────────────────────────────────────────────────────────

const cacheTaux = new Map<string, Promise<TauxAnnee>>();
function chargerTaux(livret: LivretOfficiel, annee: number): Promise<TauxAnnee> {
  const cle = `${livret}/${annee}`;
  let promesse = cacheTaux.get(cle);
  if (!promesse) {
    promesse = fetch(`/api/taux/${cle}`).then((r) => {
      if (!r.ok) throw new Error(`Taux ${cle} : ${r.status}`);
      return r.json() as Promise<TauxAnnee>;
    });
    promesse.catch(() => cacheTaux.delete(cle));
    cacheTaux.set(cle, promesse);
  }
  return promesse;
}

/** Renvoie le taux de chaque quinzaine de l'année, ou `null` si le taux manuel n'est pas encore saisi. */
async function obtenirTaux(annee: number): Promise<TauxParQuinzaine | null> {
  if (etat.livret === 'manuel') {
    const paliers = etat.tauxManuels
      .map((l, i) => ({ depuis: i === 0 ? '' : l.depuis, taux: lireTaux(l.taux) }))
      .filter((l, i): l is { depuis: string; taux: number } => l.taux !== null && (i === 0 || dateValide(l.depuis)))
      .sort((a, b) => a.depuis.localeCompare(b.depuis));
    if (!paliers.length || paliers[0]!.depuis !== '') return null;
    return (i) => {
      const debutQ = `${annee}-${String(Math.floor(i / 2) + 1).padStart(2, '0')}-${i % 2 ? '16' : '01'}`;
      return paliers.findLast((p) => p.depuis <= debutQ)!.taux;
    };
  }
  const publies = await chargerTaux(etat.livret, annee);
  return (i) => tauxDuMois(publies, Math.floor(i / 2)) ?? 0;
}

// ── Calcul ──────────────────────────────────────────────────────────────

type Calcul = Record<Methode, ResultatAnnee>;
const METHODES = ['24e', 'jours'] as const;

function operationsValides(annee: number): Operation[] {
  return etat.operations
    .flatMap((l) => {
      const montant = lireMontant(l.montant);
      if (montant === null || !dateValide(l.date) || !l.date.startsWith(`${annee}-`)) return [];
      return [{ date: l.date, montant: l.type === 'retrait' ? -Math.abs(montant) : Math.abs(montant) }];
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Chaque année se calcule seule : rien n'est repris d'une autre sans que l'utilisateur le demande. */
async function calculer(annee = etat.annee): Promise<Calcul | null> {
  const taux = await obtenirTaux(annee);
  if (!taux) return null;
  let une: (methode: Methode) => ResultatAnnee;
  if (etat.mode === 'quinzaine') {
    const soldes: Record<number, number> = {};
    for (let i = 0; i < 24; i++) {
      const v = lireMontant(etat.soldes[`${annee}-${i}`] ?? '');
      if (v !== null && v >= 0) soldes[i] = v;
    }
    une = (methode) => calculerQuinzaines({ annee, taux, methode, soldes });
  } else {
    const soldeInitial = lireMontant(etat.soldesInitiaux[annee] ?? '') ?? 0;
    const operations = operationsValides(annee);
    une = (methode) => calculerOperations({ annee, taux, methode, soldeInitial, operations });
  }
  return { '24e': une('24e'), jours: une('jours') };
}

/** Vrai si quelque chose est saisi pour cette année, dans le mode affiché. */
const anneeRemplie = (annee: number) =>
  etat.mode === 'quinzaine'
    ? Object.keys(etat.soldes).some((c) => c.startsWith(`${annee}-`))
    : annee in etat.soldesInitiaux || etat.operations.some((o) => o.date.startsWith(`${annee}-`));

// ── Résultat ────────────────────────────────────────────────────────────

let demande = 0;
/** Ce qui est affiché, pour l'export. */
let affiche: ResultatAnnee | null = null;
/** Dernier calcul lancé : un export l'attend, pour ne pas partir avec l'année précédente. */
let dernierCalcul: Promise<void> = Promise.resolve();
const actualiser = () => (dernierCalcul = recalculer());
async function recalculer() {
  enregistrer();
  const numero = ++demande;
  let calcul: Calcul | null = null;
  let panne = false;
  try {
    calcul = await calculer();
  } catch (e) {
    console.error(e);
    panne = true;
  }
  if (numero !== demande) return;
  if (!calcul) return afficherVide(panne);
  afficher(calcul);
}

function afficherVide(panne: boolean) {
  affiche = null;
  $('resultat').classList.add('sans-calcul');
  for (const id of ['total', 'total-24e', 'total-jours']) $(id).textContent = '–';
  $('recap').replaceChildren();
  $('final').textContent = panne ? '' : t.indiquezTaux;
  $('graphique').replaceChildren();
  for (const taux of $('grille').querySelectorAll('small')) taux.textContent = '';
  $('detail').replaceChildren();
  const messages = $('messages');
  messages.replaceChildren();
  if (panne) {
    const reessayer = el('button', { type: 'button', className: 'lien', textContent: t.reessayer, onclick: () => void actualiser() });
    messages.append(el('p', { className: 'alerte' }, t.tauxIndisponibles, reessayer));
  }
}

function afficher(selon: Calcul) {
  const r = selon[etat.methode];
  affiche = r;
  for (const m of METHODES) $(`total-${m}`).textContent = formaterEuros(selon[m].interets);
  $('resultat').classList.remove('sans-calcul');
  $('total').textContent = formaterEuros(r.interets);
  $('final').textContent = '';
  const signe = (v: number) => (v > 0 ? `+ ${formaterEuros(v)}` : v < 0 ? `− ${formaterEuros(-v)}` : formaterEuros(0));
  const lignes: [string, string][] = [
    [t.soldeJanvier(r.annee), formaterEuros(r.soldeInitial)],
    [etat.mode === 'operations' ? t.versementsRetraits : t.variation, signe(r.mouvements)],
    [t.interets(r.annee), signe(r.interets)],
    [t.soldeDecembre(r.annee), formaterEuros(r.soldeFinal)],
  ];
  $('recap').replaceChildren(...lignes.map(([nom, valeur]) => el('div', {}, el('dt', { textContent: nom }), el('dd', { textContent: valeur }))));
  $('reprise').hidden = anneeRemplie(r.annee) || !anneeRemplie(r.annee - 1);
  $('reprendre').textContent = t.reprendre(r.annee - 1);

  const quinzaines = etat.mode === 'quinzaine';
  $('grille').querySelectorAll('input').forEach((champ, i) => {
    const l = r.lignes[i]!;
    champ.placeholder = quinzaines ? texteMontant(l.solde) : '';
    const taux = champ.parentElement!.querySelector('small')!;
    taux.textContent = formaterTaux(l.taux);
    taux.classList.toggle('change', i > 0 && l.taux !== r.lignes[i - 1]!.taux);
  });

  afficherMessages(r, selon);
  afficherGraphique(r);
  $('detail').replaceChildren(
    ...r.lignes.map((l) =>
      el('tr', {}, el('td', { textContent: `${t.dateCourte(l.debut)} – ${t.dateCourte(l.fin)}` }), el('td', { textContent: formaterEuros(l.base) }),
        el('td', { textContent: formaterTaux(l.taux) }), el('td', { textContent: formaterEuros(l.interets) }))),
  );
}

function afficherMessages(r: ResultatAnnee, selon: Calcul) {
  const messages: [string, string][] = [];
  const reel = etat.mode === 'operations' ? etat.interetsReels[r.annee] : undefined;
  if (reel !== undefined) {
    const ecart = reel - r.interets;
    const verse = formaterEuros(reel);
    const courant = Math.abs(ecart) <= Math.max(5, r.interets * 0.003);
    if (ecart === 0) messages.push(['bon', t.banqueExacte(verse)]);
    else if (METHODES.some((m) => selon[m].interets === reel)) messages.push(['info', t.banqueAutreMethode(verse)]);
    else messages.push([courant ? 'info' : 'alerte', t.banqueEcart(verse, formaterEuros(Math.abs(ecart)), ecart > 0, courant)]);
  }
  if (etat.mode === 'operations' && etat.releves) {
    const { debut, fin } = etat.releves;
    const avant = debut > `${r.annee}-01-01` && debut < `${r.annee}-12-31` && r.soldeInitial !== 0;
    const apres = fin >= `${r.annee}-01-01` && fin < `${r.annee}-12-31` && r.annee !== ANNEE_EN_COURS && r.soldeFinal !== r.interets;
    if (avant || apres) messages.push(['info', t.couverture(t.date(debut), t.date(fin), avant, apres)]);
  }
  if (r.lignes.some((l) => l.solde < 0)) messages.push(['alerte', t.retraitsTropGrands]);
  if (r.soldeFinal < 0) messages.push(['alerte', t.soldeNegatif]);
  if (etat.livret !== 'manuel') {
    const { nom, plafond } = LIVRETS[etat.livret];
    if (Math.max(...r.lignes.map((l) => l.base)) > plafond * 100)
      messages.push(['info', t.plafondDepasse(nom, langue === 'en' ? `€${plafond.toLocaleString('en-IE')}` : `${plafond.toLocaleString('fr-FR')} €`)]);
  }
  if (r.annee === ANNEE_EN_COURS && r.interets) messages.push(['info', t.estimation]);
  $('messages').replaceChildren(...messages.map(([className, textContent]) => el('p', { className, textContent })));
}

function afficherGraphique(r: ResultatAnnee) {
  const plusGrand = Math.max(...r.lignes.map((l) => l.interets));
  const { max, graduations } = echelleEuros(plusGrand, langue);
  const lecture = el('p', { className: 'lecture' });
  const paliers = el('div', { className: 'paliers' });
  for (let i = 0; i < 24; ) {
    let fin = i;
    while (fin < 24 && r.lignes[fin]!.taux === r.lignes[i]!.taux) fin++;
    const palier = el('span', { textContent: fin - i > 1 ? formaterTaux(r.lignes[i]!.taux) : '', title: t.tauxDepuis(formaterTaux(r.lignes[i]!.taux), t.date(r.lignes[i]!.debut)) });
    palier.style.gridColumn = `${i + 1} / ${fin + 1}`;
    paliers.append(palier);
    i = fin;
  }
  const decrire = (i: number) => {
    const l = r.lignes[i]!;
    return t.lecture(t.dateCourte(l.debut), t.dateCourte(l.fin), formaterEuros(l.interets), formaterEuros(l.base), formaterTaux(l.taux));
  };
  const trace = el('div', { className: 'trace' });
  trace.setAttribute('role', 'img');
  trace.setAttribute('aria-label', t.graphique(r.annee, formaterEuros(plusGrand)));
  for (const g of graduations.slice(1)) {
    const ligne = el('span', { className: 'graduation' });
    ligne.style.bottom = `${(g.valeur / max) * 100}%`;
    trace.append(ligne);
  }
  r.lignes.forEach((l, i) => {
    const barre = el('i');
    barre.style.height = max > 0 ? `${(l.interets / max) * 100}%` : '0';
    trace.append(el('div', { className: 'colonne-q', onpointerenter: () => choisir(i) }, barre));
  });
  const choisir = (i: number | null) => {
    trace.querySelectorAll('.colonne-q').forEach((c, j) => c.classList.toggle('choisie', i === j));
    lecture.textContent = i === null ? '' : decrire(i);
  };
  trace.onpointerleave = (e) => e.pointerType === 'mouse' && choisir(null);
  const cache = { ariaHidden: 'true' };
  $('graphique').replaceChildren(
    el('div', { className: 'axe', ...cache }, ...graduations.map((g) => el('span', { textContent: g.texte }))), trace,
    el('span', { className: 'nom-axe', textContent: t.axeMois, ...cache }),
    el('div', { className: 'mois', ...cache }, ...t.moisAbreges.map((m) => el('span', {}, el('span', { className: 'long', textContent: m }), el('span', { className: 'court', textContent: m[0]!.toUpperCase() })))),
    el('span', { className: 'nom-axe', textContent: t.axeTaux, ...cache }), paliers, lecture,
  );
}

// ── Formulaires ─────────────────────────────────────────────────────────

const marquer = (champ: HTMLInputElement, valide: boolean) => champ.setAttribute('aria-invalid', String(champ.value.trim() !== '' && !valide));

function champMontant(valeur: string, nom: string, surSaisie: (v: string) => void) {
  const champ = el('input', { value: depuisEtat(valeur), inputMode: 'decimal', autocomplete: 'off', ariaLabel: nom });
  const verifier = () => marquer(champ, montantValide(champ));
  champ.oninput = () => {
    surSaisie(versEtat(champ.value));
    champ.removeAttribute('aria-invalid');
    void actualiser();
  };
  champ.onchange = verifier;
  verifier();
  return champ;
}

function construireGrille() {
  const cases = t.mois.flatMap((mois, m) => [
    el('span', { textContent: mois }),
    ...[0, 1].map((moitie) => {
      const index = m * 2 + moitie;
      const cle = `${etat.annee}-${index}`;
      const champ = champMontant(etat.soldes[cle] ?? '', t.soldeCase(mois, moitie ? t.secondeMoitie : t.premiereMoitie), (v) => {
        if (v.trim()) etat.soldes[cle] = v;
        else delete etat.soldes[cle];
      });
      return el('div', { className: 'case' }, el('small'), champ);
    }),
  ]);
  $('grille').replaceChildren(el('span'), el('span', { className: 'colonne', textContent: t.premiereMoitie }), el('span', { className: 'colonne', textContent: t.secondeMoitie }), ...cases);
}

const NOMS_TYPES: Record<TypeOperation, string> = { versement: t.versement, retrait: t.retrait };

function construireOperations() {
  const liste = $('liste-operations');
  // Seulement l'année affichée. Une ligne sans date reste visible partout.
  const visibles = etat.operations.filter((op) => !op.date || op.date.startsWith(`${etat.annee}-`));
  liste.replaceChildren(
    ...visibles.map((op, i) => {
      const type = el('select', { ariaLabel: t.typeOperation }, ...Object.entries(NOMS_TYPES).map(([value, textContent]) => el('option', { value, textContent, selected: value === op.type })));
      type.onchange = () => {
        op.type = type.value as TypeOperation;
        void actualiser();
      };
      const date = el('input', { type: 'date', value: op.date, ariaLabel: t.dateOperation, min: `${PREMIERE_ANNEE}-01-01`, max: `${ANNEE_EN_COURS}-12-31` });
      date.onchange = () => {
        op.date = date.value;
        const annee = Number(date.value.slice(0, 4));
        // Date d'une autre année : on affiche cette année-là plutôt que de faire disparaître la ligne.
        if (annee !== etat.annee && annee >= PREMIERE_ANNEE && annee <= ANNEE_EN_COURS) {
          changerAnnee(annee);
          avertir(t.autreAnnee(annee));
        } else void actualiser();
      };
      const montant = champMontant(op.montant, t.montantEuros, (v) => (op.montant = v));
      montant.placeholder = texteMontant(0);
      const supprimer = el('button', { type: 'button', className: 'supprimer', textContent: '×', ariaLabel: t.supprimerOperation(i + 1) });
      supprimer.onclick = () => {
        etat.operations.splice(etat.operations.indexOf(op), 1);
        construireOperations();
        void actualiser();
      };
      return el('div', { className: 'operation' }, type, date, el('span', { className: 'champ-euro' }, montant), supprimer);
    }),
  );
  if (!visibles.length) liste.append(el('p', { className: 'vide', textContent: t.aucuneOperation(etat.annee) }));
}

function construireTaux() {
  $('liste-taux').replaceChildren(
    ...etat.tauxManuels.map((l, i) => {
      const taux = el('input', { value: tauxDepuisEtat(l.taux), inputMode: 'decimal', autocomplete: 'off', placeholder: texteMontant(200), ariaLabel: t.tauxAnnuelAide });
      taux.oninput = () => {
        l.taux = taux.value;
        taux.removeAttribute('aria-invalid');
        void actualiser();
      };
      taux.onchange = () => marquer(taux, lireTaux(taux.value) !== null);
      const champ = el('span', { className: 'champ-euro champ-taux' }, taux);
      if (i === 0) return el('div', { className: 'ligne-taux' }, el('span', { textContent: t.tauxAnnuel }), champ);
      const depuis = el('input', { type: 'date', value: l.depuis, ariaLabel: t.dateTaux });
      depuis.onchange = () => {
        l.depuis = depuis.value;
        void actualiser();
      };
      const supprimer = el('button', { type: 'button', className: 'supprimer', textContent: '×', ariaLabel: t.supprimerTaux });
      supprimer.onclick = () => {
        etat.tauxManuels.splice(i, 1);
        construireTaux();
        void actualiser();
      };
      return el('div', { className: 'ligne-taux' }, el('span', { textContent: t.aPartirDu }), depuis, champ, supprimer);
    }),
  );
}

function changerAnnee(annee: number) {
  etat.annee = Math.min(Math.max(annee, PREMIERE_ANNEE), ANNEE_EN_COURS);
  construire();
}

/** Reconstruit toute la saisie à partir de l'état. */
function construire() {
  for (const nom of ['livret', 'mode', 'methode'] as const)
    for (const r of document.querySelectorAll<HTMLInputElement>(`input[name="${nom}"]`)) r.checked = r.value === etat[nom];
  const operations = etat.mode === 'operations';
  // Les deux zones gardent leur place : le panneau ne change pas de taille d'un mode à l'autre.
  $('zone-quinzaine').classList.toggle('inactive', operations);
  $('zone-operations').classList.toggle('inactive', !operations);
  $('zone-taux').hidden = etat.livret !== 'manuel';
  $<HTMLSelectElement>('annee').value = String(etat.annee);
  $<HTMLButtonElement>('annee-moins').disabled = etat.annee === PREMIERE_ANNEE;
  $<HTMLButtonElement>('annee-plus').disabled = etat.annee === ANNEE_EN_COURS;
  for (const e of document.querySelectorAll('[data-annee]')) e.textContent = String(etat.annee);
  for (const e of document.querySelectorAll('[data-annee-avant]')) e.textContent = String(etat.annee - 1);
  $<HTMLInputElement>('solde-initial').value = depuisEtat(etat.soldesInitiaux[etat.annee] ?? '');
  construireGrille();
  construireOperations();
  construireTaux();
  void actualiser();
}

for (const nom of ['livret', 'mode', 'methode'] as const)
  for (const r of document.querySelectorAll<HTMLInputElement>(`input[name="${nom}"]`))
    r.onchange = () => {
      Object.assign(etat, { [nom]: r.value });
      construire();
    };
$('annee').append(
  ...Array.from({ length: ANNEE_EN_COURS - PREMIERE_ANNEE + 1 }, (_, i) => String(ANNEE_EN_COURS - i)).map((a) => el('option', { value: a, textContent: a })),
);
$('annee').onchange = () => changerAnnee(Number($<HTMLSelectElement>('annee').value));
$('annee-moins').onclick = () => changerAnnee(etat.annee - 1);
$('annee-plus').onclick = () => changerAnnee(etat.annee + 1);
$<HTMLInputElement>('solde-initial').oninput = (e) => {
  const value = versEtat((e.target as HTMLInputElement).value);
  if (value.trim()) etat.soldesInitiaux[etat.annee] = value;
  else delete etat.soldesInitiaux[etat.annee];
  (e.target as HTMLInputElement).removeAttribute('aria-invalid');
  void actualiser();
};
$<HTMLInputElement>('solde-initial').onchange = (e) => marquer(e.target as HTMLInputElement, montantValide(e.target as HTMLInputElement));
for (const type of ['versement', 'retrait'] as const)
  $(`ajouter-${type}`).onclick = () => {
    etat.operations.push({ type, date: '', montant: '' });
    construireOperations();
    $('liste-operations').querySelector<HTMLInputElement>('.operation:last-child input[type="date"]')?.focus();
    enregistrer();
  };
$('reprendre').onclick = async () => {
  const annee = etat.annee;
  const avant = await calculer(annee - 1).catch(() => null);
  if (!avant || annee !== etat.annee) return;
  const solde = versEtat(texteMontant(avant[etat.methode].soldeFinal));
  if (etat.mode === 'quinzaine') etat.soldes[`${annee}-0`] = solde;
  else etat.soldesInitiaux[annee] = solde;
  construire();
};
$('ajouter-taux').onclick = () => {
  etat.tauxManuels.push({ depuis: '', taux: '' });
  construireTaux();
};
$('effacer').onclick = () => {
  if (!confirm(t.effacerTout)) return;
  etat = { ...etatVide(), livret: etat.livret, mode: etat.mode };
  nomOuvert = '';
  avertir(null);
  construire();
};

// ── Import de relevés ───────────────────────────────────────────────────

const fichiers = $<HTMLInputElement>('fichiers');
const dialogue = $<HTMLDialogElement>('dialogue');
let historique: Historique | null = null;

$('importer').onclick = () => fichiers.click();
fichiers.onchange = () => {
  const choisis = [...(fichiers.files ?? [])];
  fichiers.value = '';
  if (choisis.length) void importer(choisis);
};
const zone = $('saisie');
zone.ondragover = (e) => e.preventDefault();
zone.ondrop = (e) => {
  e.preventDefault();
  const pdfs = [...(e.dataTransfer?.files ?? [])].filter((f) => f.type === 'application/pdf');
  if (pdfs.length) void importer(pdfs);
};

async function importer(choisis: File[]) {
  const bouton = $<HTMLButtonElement>('importer');
  bouton.disabled = true;
  bouton.textContent = t.lectureEnCours;
  const messages: [string, string][] = [];
  const releves: Releve[] = [];
  try {
    const { lireMots } = await import('./pdf');
    for (const fichier of choisis) {
      try {
        const mots = await lireMots(fichier);
        const r = lireReleve(mots);
        if (!mots.some((m) => m.texte.trim())) messages.push(['alerte', t.pdfSansTexte(fichier.name)]);
        else if (!r.soldePrecedent?.date) messages.push(['alerte', t.modeleInconnu(fichier.name)]);
        else {
          releves.push(r);
          const [debut, fin] = [t.date(r.soldePrecedent.date), r.nouveauSolde?.date ? t.date(r.nouveauSolde.date) : null];
          if (r.equilibre) messages.push(['bon', t.releveJuste(fichier.name, debut, fin)]);
          else messages.push(['alerte', t.releveFaux(fichier.name, debut, fin, r.equilibre === null)]);
        }
      } catch (e) {
        console.error(e);
        messages.push(['alerte', t.pdfIllisible(fichier.name)]);
      }
    }
  } finally {
    bouton.disabled = false;
    bouton.textContent = t.importer;
  }

  const melange = comptesDifferents(releves);
  historique = melange ? null : assembler(releves, t.libelleTrou);
  if (melange) messages.push(['alerte', t.livretsDifferents]);
  for (const trou of historique?.trous ?? []) messages.push(['alerte', t.releveManquant(t.date(trou.debut), t.date(trou.fin), formaterEuros(trou.ecart))]);
  if (historique?.livret === 'manuel') messages.push(['info', t.tauxLivretJeune]);
  if (historique?.operations.some((o) => o.sensIncertain)) messages.push(['alerte', t.sensIncertain]);
  if (releves.some((r) => r.operations.some((o) => o.interetsAnnee !== undefined)) && !melange) messages.push(['info', t.interetsIgnores]);
  if (historique && (etat.operations.length || Object.keys(etat.soldesInitiaux).length)) messages.push(['info', t.remplacera]);

  const apercu = $('apercu');
  apercu.replaceChildren(el('div', { className: 'messages' }, ...messages.map(([className, textContent]) => el('p', { className, textContent }))));
  if (historique) {
    const h = historique;
    apercu.append(
      el('p', { textContent: `${h.livret === 'manuel' ? t.livretJeune : h.livret ? LIVRETS[h.livret].nom : t.livretInconnu}. ${Object.entries(h.soldesInitiaux).map(([a, s]) => t.soldeAnnee(a, formaterEuros(s))).join(' ')}` }),
      el('div', { className: 'tableau' }, el('table', {}, el('tbody', {},
        ...h.operations.map((o) => el('tr', {}, el('td', { textContent: t.date(o.date) }), el('td', { textContent: o.libelle }), el('td', { textContent: formaterEuros(o.montant) })))))),
    );
    if (!h.operations.length) apercu.append(el('p', { textContent: t.aucuneSurPeriode }));
  }
  $('valider-import').hidden = !historique;
  dialogue.showModal();
}

$('annuler-import').onclick = () => dialogue.close();
$('valider-import').onclick = async () => {
  const h = historique;
  if (!h) return;
  dialogue.close();
  const interetsReels = h.interets;
  // On affiche l'année dont les intérêts sont connus, sinon la dernière qui a bougé.
  const annees = [...Object.keys(interetsReels), ...h.operations.map((o) => o.date.slice(0, 4))].map(Number);
  const connues = Object.keys(interetsReels).map(Number);
  const annee = connues.length ? Math.max(...connues) : annees.length ? Math.max(...annees) : Math.max(...Object.keys(h.soldesInitiaux).map(Number));
  etat = {
    ...etat,
    livret: h.livret ?? etat.livret,
    mode: 'operations',
    soldesInitiaux: Object.fromEntries(Object.entries(h.soldesInitiaux).map(([a, s]) => [a, versEtat(texteMontant(s))])),
    releves: { debut: h.debut, fin: h.fin },
    annee: Math.min(Math.max(annee, PREMIERE_ANNEE), ANNEE_EN_COURS),
    interetsReels,
    operations: h.operations.map((o) => ({ type: o.montant < 0 ? 'retrait' : 'versement', date: o.date, montant: versEtat(texteMontant(Math.abs(o.montant))) })),
  };
  // Si une méthode retombe exactement sur les intérêts versés par la banque, on la choisit.
  const calcul = await calculer().catch(() => null);
  const exacte = calcul && METHODES.find((m) => calcul[m].interets === interetsReels[etat.annee]);
  if (exacte) etat.methode = exacte;
  construire();
  if (etat.livret === 'manuel') document.querySelector<HTMLInputElement>('#liste-taux input')?.focus();
};

// ── Saisies enregistrées et partage ─────────────────────────────────────

/** Nom de la saisie ouverte ou enregistrée en dernier. */
let nomOuvert = '';

function avertir(texte: string | null) {
  $('avis').hidden = !texte;
  $('texte-avis').textContent = texte ?? '';
}
$('fermer-avis').onclick = () => avertir(null);
for (const b of document.querySelectorAll<HTMLElement>('[data-fermer]')) b.onclick = () => b.closest('dialog')!.close();

/** Remplace la saisie en cours sans la perdre. */
function ouvrir(nouvelle: Etat, annonce: string) {
  let gardee: string | null = null;
  try {
    gardee = mettreDeCote(etat);
  } catch {
    if (!estVide(etat) && !confirm(t.remplacerMalgreTout)) return false;
  }
  etat = nouvelle;
  construire();
  avertir(`${annonce}${gardee ? t.precedenteGardee(gardee) : ''}`);
  return true;
}

const dialogueSaisies = $<HTMLDialogElement>('dialogue-saisies');
const champNom = $<HTMLInputElement>('nom-saisie');
function erreurSaisie(texte: string | null) {
  $('erreur-saisie').hidden = !texte;
  $('erreur-saisie').textContent = texte ?? '';
}
/** Remplace la ligne d'une saisie par un champ pour changer son nom. */
function ligneRenommer(ligne: HTMLElement, ancien: string) {
  const champ = el('input', { value: ancien, maxLength: 60, autocomplete: 'off', required: true, ariaLabel: t.nouveauNom(ancien) });
  const fermer = (nom: string) => {
    erreurSaisie(null);
    afficherSaisies();
    // Le focus revient sur la ligne, pour continuer au clavier.
    [...$('liste-saisies').querySelectorAll<HTMLElement>('.renommer')].find((b) => b.dataset.nom === nom)?.focus();
  };
  const formulaire = el('form', { className: 'renommage' }, champ,
    el('button', { type: 'submit', className: 'bouton principal', textContent: t.valider }),
    el('button', { type: 'button', className: 'bouton', textContent: t.annuler, onclick: () => fermer(ancien) }));
  formulaire.onsubmit = (e) => {
    e.preventDefault();
    const nom = champ.value.trim();
    if (!nom) return;
    try {
      if (!renommerSaisie(ancien, nom)) return erreurSaisie(t.nomPris(nom));
    } catch {
      return erreurSaisie(t.stockageRefuse);
    }
    if (nomOuvert === ancien) nomOuvert = nom;
    if (champNom.value.trim() === ancien) champNom.value = nom;
    fermer(nom);
  };
  // Échap annule le renommage sans fermer toute la fenêtre.
  champ.onkeydown = (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    fermer(ancien);
  };
  ligne.replaceChildren(formulaire);
  champ.select();
}
function afficherSaisies() {
  const saisies = listerSaisies();
  const existe = saisies.some((s) => s.nom === champNom.value.trim());
  $('enregistrer-saisie').textContent = existe ? t.remplacer : t.enregistrer;
  $('liste-saisies').replaceChildren(
    ...saisies.map((s) => {
      const bouton = el('button', { type: 'button', className: 'bouton', textContent: t.ouvrir, ariaLabel: t.ouvrirNom(s.nom) });
      bouton.onclick = () => {
        if (!ouvrir(s.etat, t.estOuverte(s.nom))) return;
        nomOuvert = s.nom;
        dialogueSaisies.close();
      };
      const supprimer = el('button', { type: 'button', className: 'supprimer', textContent: '×', ariaLabel: t.supprimerNom(s.nom) });
      supprimer.onclick = () => {
        if (!confirm(t.confirmerSuppression(s.nom))) return;
        supprimerSaisie(s.nom);
        afficherSaisies();
      };
      const livret = s.etat.livret === 'manuel' ? t.tauxManuel : LIVRETS[s.etat.livret].nom;
      const date = new Date(s.date);
      const renommer = el('button', { type: 'button', className: 'bouton renommer', textContent: t.renommer, ariaLabel: t.renommerNom(s.nom) });
      renommer.dataset.nom = s.nom;
      const ligne = el('li', {}, el('span', {}, el('b', { textContent: s.nom }), el('small', { textContent: `${livret}${Number.isNaN(+date) ? '' : t.enregistreeLe(t.jour(date))}` })), bouton, renommer, supprimer);
      renommer.onclick = () => ligneRenommer(ligne, s.nom);
      return ligne;
    }),
  );
  if (!saisies.length) $('liste-saisies').append(el('li', { className: 'vide', textContent: t.aucuneSaisie }));
}
$('ouvrir-saisies').onclick = () => {
  champNom.value = nomOuvert;
  erreurSaisie(null);
  afficherSaisies();
  dialogueSaisies.showModal();
};
champNom.oninput = afficherSaisies;
$<HTMLFormElement>('form-saisie').onsubmit = (e) => {
  e.preventDefault();
  const nom = champNom.value.trim();
  if (!nom) return;
  if (estVide(etat)) return erreurSaisie(t.saisieVide);
  try {
    enregistrerSous(nom, etat);
    nomOuvert = nom;
    erreurSaisie(null);
  } catch {
    erreurSaisie(t.stockageRefuse);
  }
  afficherSaisies();
};

$('partager').onclick = async () => {
  if (estVide(etat)) return avertir(t.saisieVide);
  $<HTMLInputElement>('lien').value = `${location.origin}${location.pathname}${await coder(etat)}`;
  $('copier-lien').textContent = t.copierLien;
  $<HTMLDialogElement>('dialogue-partage').showModal();
};
$('copier-lien').onclick = async () => {
  const champ = $<HTMLInputElement>('lien');
  champ.select();
  try {
    await navigator.clipboard.writeText(champ.value);
    $('copier-lien').textContent = t.lienCopie;
  } catch {
    $('copier-lien').textContent = t.copierClavier;
  }
};

async function ouvrirLien() {
  const { hash } = location;
  if (!lienContientSaisie(hash)) return;
  // Le lien est retiré de l'adresse : recharger la page n'écrasera pas les changements suivants.
  history.replaceState(null, '', location.pathname);
  try {
    if (ouvrir(await decoder(hash), t.depuisLien)) nomOuvert = '';
  } catch {
    avertir(t.lienAbime);
  }
}
window.addEventListener('hashchange', () => void ouvrirLien());

// ── Aide et exports ─────────────────────────────────────────────────────

const bulle = $('aide-methode');
bulle.addEventListener('beforetoggle', (e) => {
  if ((e as ToggleEvent).newState !== 'open') return;
  const r = document.querySelector('.question')!.getBoundingClientRect();
  bulle.style.top = `${r.bottom + scrollY + 10}px`;
  bulle.style.left = `${Math.max(16, Math.min(r.left - 24, document.documentElement.clientWidth - 376))}px`;
});

function rapport(r: ResultatAnnee): Rapport {
  return {
    livret: etat.livret === 'manuel' ? t.livretManuel : LIVRETS[etat.livret].nom,
    methode: etat.methode,
    resultat: r,
    operations: etat.mode === 'operations' ? operationsValides(r.annee) : null,
    interetsBanque: (etat.mode === 'operations' && etat.interetsReels[r.annee]) || null,
    estimation: r.annee === ANNEE_EN_COURS,
  };
}

function brancherExport(id: string, extension: string, creer: (r: Rapport) => Promise<Blob>) {
  const bouton = $<HTMLButtonElement>(id);
  const nom = bouton.textContent!;
  bouton.onclick = async () => {
    bouton.disabled = true;
    bouton.textContent = t.creation;
    try {
      await dernierCalcul;
      if (!affiche) {
        bouton.textContent = nom;
        return;
      }
      const donnees = rapport(affiche);
      const url = URL.createObjectURL(await creer(donnees));
      el('a', { href: url, download: `${t.nomFichier(etat.livret, donnees.resultat.annee)}.${extension}` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      bouton.textContent = nom;
    } catch (e) {
      console.error(e);
      bouton.textContent = t.echecExport;
    } finally {
      bouton.disabled = false;
    }
  };
}
brancherExport('export-pdf', 'pdf', async (r) => (await import('./export-pdf')).creerPdf(r));
brancherExport('export-excel', 'xlsx', async (r) => (await import('./export-excel')).creerExcel(r));

// Le Worker écrit déjà ces taux dans la page ; on complète ceux qu'il n'a pas eus à temps.
for (const e of document.querySelectorAll<HTMLElement>('[data-taux-actuel]')) {
  if (e.textContent!.includes('%')) continue;
  chargerTaux(e.dataset.tauxActuel as LivretOfficiel, ANNEE_EN_COURS)
    .then((publies) => (e.textContent = formaterTaux(tauxDuMois(publies, new Date().getMonth())!)))
    .catch(() => {});
}

construire();
void ouvrirLien();
void activerVerre($('scene'), $('racine-verre'));
