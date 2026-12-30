/**
 * lib/surface.ts — Surface visible du site (décembre 2026 : recentrage sur le montage de dossiers).
 *
 * Rien n'est supprimé : chaque module garde son code, ses tables et ses routes API.
 * Un module « masqué » disparaît des menus, des pages publiques et du plan du site,
 * et ses pages redirigent (voir proxy.ts). Pour le réactiver : passer l'interrupteur à true.
 *
 * Ce module n'importe rien : il est utilisé par le middleware, les pages serveur et les composants client.
 */

export const MODULES = {
  montage: true,        // Montage de dossiers d'appel d'offres — activité centrale
  formations: true,     // Inscription aux formations (page d'inscription, pas de vente en ligne)
  recrutement: true,    // Avis de recrutement et candidatures en ligne
  veille: true,         // Veille des marchés (espace client et admin)
  boutique: false,      // Boutique de modèles et guides
  blog: false,          // Blog et articles
  catalogue: true,      // Catalogue public des offres à prix fixe des prestataires (plans, études…)
  affiliation: true,    // Affiliation : lien, commissions et versements des clients
  produits: false,      // Admin : produits de la boutique
  ressources: false,    // Admin : ressources
  marketing: false,     // Admin : campagnes marketing
  temoignages: false,   // Admin : témoignages
  analytics: false,     // Admin : analytics
} as const;

export type Module = keyof typeof MODULES;

/** Domaines du catalogue vendus en ligne (lib/catalogue.ts) ; les autres restent en base pour les dossiers existants. */
export const DOMAINES_VISIBLES: readonly string[] = ["marches-publics"];

export const domaineVisible = (id: string | null | undefined) => Boolean(id && DOMAINES_VISIBLES.includes(id));

/** Chemins (préfixes) des pages d'un module. */
const CHEMINS: Record<Module, string[]> = {
  montage: [],
  formations: ["/formations", "/dashboard/admin/formations"],
  recrutement: ["/recrutement", "/dashboard/admin/recrutement"],
  veille: ["/dashboard/client/veille", "/dashboard/admin/veille"],
  boutique: ["/boutique"],
  blog: ["/blog", "/dashboard/admin/blog"],
  catalogue: ["/catalogue", "/dashboard/client/commander"],
  affiliation: ["/dashboard/client/affiliation", "/dashboard/admin/affiliation"],
  produits: ["/dashboard/admin/produits"],
  ressources: ["/dashboard/admin/ressources"],
  marketing: ["/dashboard/admin/marketing"],
  temoignages: ["/dashboard/admin/temoignages"],
  analytics: ["/dashboard/admin/analytics"],
};

/** Préfixes de chemins actuellement masqués. */
export const CHEMINS_MASQUES: readonly string[] = (Object.keys(MODULES) as Module[])
  .filter((m) => !MODULES[m])
  .flatMap((m) => CHEMINS[m]);

/** Vrai si ce chemin appartient à un module masqué. */
export function cheminMasque(pathname: string): boolean {
  return CHEMINS_MASQUES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Où renvoyer un visiteur qui tombe sur une page masquée. */
export function redirectionMasque(pathname: string): string {
  if (pathname.startsWith("/dashboard/admin")) return "/dashboard/admin";
  if (pathname.startsWith("/dashboard")) return "/dashboard/client";
  return "/";
}

/** Filtre une liste de liens { href } pour ne garder que les pages visibles. */
export function liensVisibles<T extends { href: string }>(liens: T[]): T[] {
  return liens.filter((l) => !cheminMasque(l.href));
}
