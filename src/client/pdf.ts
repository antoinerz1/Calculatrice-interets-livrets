import type { Mot } from '../lib/releve';
import urlWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

/** Extrait les mots d'un PDF avec leur position. Le fichier ne quitte pas le navigateur. */
export async function lireMots(fichier: File): Promise<Mot[]> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = urlWorker;
  const tache = pdfjs.getDocument({ data: new Uint8Array(await fichier.arrayBuffer()) });
  try {
    const pdf = await tache.promise;
    const mots: Mot[] = [];
    for (let page = 1; page <= pdf.numPages; page++) {
      const contenu = await (await pdf.getPage(page)).getTextContent();
      for (const item of contenu.items) {
        if (!('str' in item)) continue;
        const [x, y] = [item.transform[4] as number, item.transform[5] as number];
        mots.push({ texte: item.str, x, droite: x + item.width, y, page });
      }
    }
    return mots;
  } finally {
    await tache.destroy();
  }
}
