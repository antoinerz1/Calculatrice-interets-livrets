import type { LiquidGlass } from '@ybouane/liquidglass';

/**
 * Effet « liquid glass ».
 *
 * La bibliothèque recapture le contenu d'un élément à chaque modification, ce qui serait trop
 * lourd pour un tableau de saisie. Les plaques de verre sont donc des éléments vides, placés
 * derrière les panneaux et calés sur leur position. Sans WebGL, le CSS prend le relais.
 */
const LARGEUR_MIN = 960;
const TEXTURE_MAX = 4096;

export async function activerVerre(scene: HTMLElement, racine: HTMLElement) {
  const panneaux = [...scene.querySelectorAll<HTMLElement>('[data-verre]')];
  const plaques = panneaux.map((panneau) => {
    const plaque = document.createElement('div');
    plaque.className = 'plaque';
    plaque.dataset.config = panneau.dataset.verre;
    return plaque;
  });
  let instance: LiquidGlass | null = null;
  let enCours = false;

  const placer = () => {
    const origine = racine.getBoundingClientRect();
    panneaux.forEach((panneau, i) => {
      const r = panneau.getBoundingClientRect();
      Object.assign(plaques[i]!.style, {
        left: `${r.left - origine.left}px`,
        top: `${r.top - origine.top}px`,
        width: `${r.width}px`,
        height: `${r.height}px`,
      });
    });
    instance?.markChanged();
  };
  const possible = () => {
    const r = racine.getBoundingClientRect();
    return (
      window.innerWidth >= LARGEUR_MIN &&
      Math.max(r.width, r.height) * devicePixelRatio <= TEXTURE_MAX &&
      !matchMedia('(prefers-reduced-transparency: reduce), (forced-colors: active)').matches
    );
  };
  const arreter = () => {
    instance?.destroy();
    instance = null;
    plaques.forEach((p) => p.remove());
    scene.classList.remove('verre-actif');
  };
  const actualiser = async () => {
    if (enCours) return;
    if (!possible()) return arreter();
    if (instance) return placer();
    enCours = true;
    try {
      racine.append(...plaques);
      placer();
      const { LiquidGlass } = await import('@ybouane/liquidglass');
      await racine.querySelector('img')?.decode();
      instance = await LiquidGlass.init({
        root: racine,
        glassElements: plaques,
        defaults: {
          blurAmount: 0.16, refraction: 0.95, chromAberration: 0.14, edgeHighlight: 0.16, specular: 0.18,
          cornerRadius: 34, zRadius: 26, saturation: 0.12, brightness: -0.06, shadowOpacity: 0.35, shadowSpread: 18, shadowOffsetY: 6,
        },
      });
      scene.classList.add('verre-actif');
    } catch (e) {
      console.warn('Effet de verre WebGL indisponible, repli en CSS', e);
      arreter();
      observateur.disconnect();
    } finally {
      enCours = false;
      if (instance) placer();
    }
  };
  const observateur = new ResizeObserver(() => void actualiser());
  observateur.observe(scene);
  panneaux.forEach((p) => observateur.observe(p));
}
