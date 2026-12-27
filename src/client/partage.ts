/**
 * Lien de partage : la saisie est compressée dans la partie du lien située après « # ».
 * Le navigateur n'envoie jamais cette partie au serveur.
 */
import { nettoyer, type Etat } from './etat';

const PREFIXE = '#s=';
/** Taille maximale une fois décompressée : un lien piégé ne peut pas saturer la mémoire. */
const TAILLE_MAX = 300_000;

export const lienContientSaisie = (hash: string) => hash.startsWith(PREFIXE);

export async function coder(e: Etat): Promise<string> {
  const operations = e.mode === 'operations';
  // Seulement ce qui est affiché : une saisie oubliée dans l'autre mode ne part pas avec le lien.
  const donnees = [
    1, e.livret, operations ? 1 : 0, e.methode === 'jours' ? 1 : 0, e.annee,
    operations ? e.soldesInitiaux : e.soldes,
    operations ? e.operations.map((o) => [o.type === 'retrait' ? 1 : 0, o.date, o.montant]) : [],
    operations ? e.interetsReels : {},
    e.livret === 'manuel' ? e.tauxManuels.map((l) => [l.depuis, l.taux]) : [],
    operations && e.releves ? [e.releves.debut, e.releves.fin] : null,
  ];
  const flux = new Blob([JSON.stringify(donnees)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  let binaire = '';
  for (const octet of new Uint8Array(await new Response(flux).arrayBuffer())) binaire += String.fromCharCode(octet);
  return PREFIXE + btoa(binaire).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Lève une erreur si le lien est abîmé. */
export async function decoder(hash: string): Promise<Etat> {
  const binaire = atob(hash.slice(PREFIXE.length).replace(/-/g, '+').replace(/_/g, '/'));
  const flux = new Blob([Uint8Array.from(binaire, (c) => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const lecteur = flux.pipeThrough(new TextDecoderStream()).getReader();
  let json = '';
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    json += value;
    if (json.length > TAILLE_MAX) {
      await lecteur.cancel();
      throw new Error('Lien trop volumineux');
    }
  }
  const d = JSON.parse(json);
  if (!Array.isArray(d) || d[0] !== 1) throw new Error('Version de lien inconnue');
  const [, livret, operations, jours, annee, soldes, ops, interetsReels, taux, periode] = d;
  const paires = (v: unknown) => (Array.isArray(v) ? v.filter(Array.isArray) : []);
  return nettoyer({
    livret, annee, interetsReels,
    releves: Array.isArray(periode) ? { debut: periode[0], fin: periode[1] } : null,
    mode: operations ? 'operations' : 'quinzaine',
    methode: jours ? 'jours' : '24e',
    [operations ? 'soldesInitiaux' : 'soldes']: soldes,
    operations: paires(ops).map(([retrait, date, montant]) => ({ type: retrait ? 'retrait' : 'versement', date, montant })),
    tauxManuels: paires(taux).map(([depuis, valeur]) => ({ depuis, taux: valeur })),
  });
}
