import { Metadata } from "next";
import { notFound } from "next/navigation";
import prisma from "@/lib/prisma";
import FormationForm, { type FormationHighlight } from "./FormationForm";
import { dateHeure, dateSeance, finInscriptions } from "@/lib/formations";
import { lireSession } from "@/lib/formations-serveur";

// ── Contenu riche par slug ────────────────────────────────────────────────────
// Permet d'enrichir une formation sans toucher au schéma Prisma.
const FORMATION_RICH_CONTENT: Record<string, {
  about?: string;
  highlights?: FormationHighlight[];
  heroImage?: string;
  audience?: string[];
  inclusText?: string;
  certificat?: boolean; // false : aucun certificat annoncé
  whatsapp?: string; // format local, ex: "01 40 80 91 08" — converti en lien wa.me
  ogImage?: { url: string; width: number; height: number }; // image de l'aperçu de lien (WhatsApp, réseaux sociaux)
}> = {
  "ia-marches-publics": {
    about:
      "Vous perdez du temps à rédiger vos dossiers d'appels d'offres ? Vous voulez améliorer la qualité technique de vos propositions et augmenter vos chances de succès ? Cette formation intensive vous montre concrètement comment exploiter l'intelligence artificielle pour rédiger plus vite, structurer des offres gagnantes et décrocher plus de marchés publics.",
    highlights: [
      { icon: "fas fa-pen-to-square",       text: "Rédiger vos DAO plus rapidement grâce aux outils IA" },
      { icon: "fas fa-trophy",              text: "Structurer des offres compétitives et percutantes" },
      { icon: "fas fa-chart-line",          text: "Améliorer la qualité technique de vos propositions" },
      { icon: "fas fa-clock",               text: "Gagner du temps sur chaque appel d'offres public" },
      { icon: "fas fa-briefcase",           text: "Méthodes concrètes issues de cas réels" },
      { icon: "fas fa-screwdriver-wrench",  text: "Outils professionnels immédiatement applicables" },
      { icon: "fas fa-certificate",         text: "Certificat professionnel Shift Up délivré à l'issue" },
    ],
    heroImage: "/images/formations/ia-marches-publics.png",
    inclusText: "supports PDF, accès outils IA",
  },
  "montage-dossiers-soumission": {
    about:
      "Ne perdez plus un marché à cause d'un dossier mal monté. Cette formation pratique vous fait passer de la lecture du dossier d'appel d'offres à la préparation d'une soumission structurée, conforme et professionnelle — selon les procédures béninoises et celles de la Banque mondiale.",
    highlights: [
      { icon: "fas fa-magnifying-glass",    text: "Analyser un dossier d'appel d'offres" },
      { icon: "fas fa-list-check",          text: "Critères d'éligibilité et de qualification" },
      { icon: "fas fa-folder-open",         text: "Pièces administratives du dossier" },
      { icon: "fas fa-toolbox",             text: "Montage de l'offre technique" },
      { icon: "fas fa-calculator",          text: "Construction de l'offre financière" },
      { icon: "fas fa-circle-check",        text: "Conformité et cohérence du dossier" },
      { icon: "fas fa-landmark",            text: "Passation des marchés publics au Bénin" },
      { icon: "fas fa-globe",               text: "Marchés financés par la Banque mondiale" },
      { icon: "fas fa-triangle-exclamation",text: "Erreurs fréquentes et causes de rejet" },
      { icon: "fas fa-trophy",              text: "Soumission professionnelle et compétitive" },
    ],
    audience: [
      "Entreprises et PME", "Entrepreneurs", "Responsables administratifs",
      "Chargés des marchés publics", "Consultants", "Bureaux d'études",
      "ONG et associations", "Fournisseurs et prestataires",
    ],
    inclusText: "méthodologie complète, supports PDF, accompagnement post-formation",
    whatsapp: "01 40 80 91 08",
    ogImage: { url: "/images/formations/ia-marches-publics.png", width: 1536, height: 1024 },
  },
  "montage-dossiers-2027": {
    about:
      "Les entreprises qui répondent aux appels d'offres ont besoin de personnes qui savent monter un dossier complet et conforme. Vous apprenez ce travail de bout en bout, en ligne, pour vos propres soumissions ou pour en faire un service payant en 2027.",
    highlights: [
      { icon: "fas fa-magnifying-glass", text: "Lire un dossier d'appel d'offres et relever ce qui élimine" },
      { icon: "fas fa-folder-open",      text: "Réunir les pièces administratives exigées" },
      { icon: "fas fa-toolbox",          text: "Monter l'offre technique" },
      { icon: "fas fa-calculator",       text: "Construire et justifier l'offre financière" },
      { icon: "fas fa-circle-check",     text: "Contrôler le dossier et le déposer dans les délais" },
      { icon: "fas fa-handshake",        text: "Vendre ce service via shiftup.bj" },
    ],
    audience: [
      "Personnes qui cherchent un nouveau revenu", "Entrepreneurs et PME", "Assistants et responsables administratifs",
      "Étudiants et jeunes diplômés", "Consultants indépendants", "ONG et associations",
    ],
    inclusText: "supports de cours",
    certificat: false,
    ogImage: { url: "/images/formations/montage-dossiers-2027.png", width: 1200, height: 630 },
  },
  "mon-premier-dossier": {
    about:
      "Vous choisissez un appel d'offres et vous montez le dossier vous-même, une partie par semaine. Votre travail est corrigé avant la fin. Si vous n'avez pas encore d'entreprise, vous travaillez avec une entreprise d'exemple. Le groupe est limité à 20 personnes pour que chaque dossier soit corrigé.",
    highlights: [
      { icon: "fas fa-magnifying-glass", text: "Lire un appel d'offres et repérer ce qui élimine" },
      { icon: "fas fa-folder-open",      text: "Réunir et vérifier les pièces demandées" },
      { icon: "fas fa-toolbox",          text: "Rédiger l'offre technique" },
      { icon: "fas fa-calculator",       text: "Calculer et présenter l'offre financière" },
      { icon: "fas fa-circle-check",     text: "Contrôler le dossier avant de le déposer" },
    ],
    audience: [
      "Débutants qui n'ont jamais monté de dossier", "Entrepreneurs et PME qui veulent répondre eux-mêmes",
      "Assistants et comptables à qui l'on confie les dossiers", "Jeunes diplômés",
    ],
    inclusText: "supports de cours, correction de votre dossier",
    certificat: false,
    ogImage: { url: "/images/formations/mon-premier-dossier.png", width: 1200, height: 630 },
  },
};

/** Heure de la requête (page rendue à chaque visite). */
function instant() {
  return Date.now();
}

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ succes?: string; ref?: string; echec?: string; attente?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const f = await prisma.formation.findUnique({ where: { slug, isActive: true } });
  if (!f) return { title: "Formation introuvable" };

  const description = f.description ?? `Inscription à la formation ${f.titre} — SHIFT UP`;
  const ogImage = FORMATION_RICH_CONTENT[slug]?.ogImage;

  return {
    title: f.titre,
    description,
    // Session passée : retirée des moteurs de recherche
    robots: f.dateDebut.getTime() > Date.now() ? { index: true, follow: true } : { index: false, follow: true },
    ...(ogImage && {
      openGraph: {
        title: f.titre,
        description,
        images: [{ url: ogImage.url, width: ogImage.width, height: ogImage.height, alt: f.titre }],
      },
      twitter: {
        card: "summary_large_image",
        title: f.titre,
        description,
        images: [ogImage.url],
      },
    }),
  };
}

// ── Slugs associés pour le sélecteur de session ──────────────────────────────
// Pour une formation présentielle, liste les slugs des variantes à afficher côte à côte.
const SESSION_SIBLINGS: Record<string, { label: string; icon: string; badge?: string; siblingSlug: string; siblingLabel: string; siblingIcon: string }> = {
  "ia-marches-publics": {
    label:        "Présentiel",
    icon:         "fas fa-users",
    badge:        "Meilleure offre",
    siblingSlug:  "ia-marches-publics-enligne",
    siblingLabel: "En ligne",
    siblingIcon:  "fas fa-laptop",
  },
};

export default async function FormationPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const sp = await searchParams;

  const includeCount = { _count: { select: { inscriptions: { where: { status: "PAIEMENT_CONFIRME" } } } } } as const;

  // Cherche la formation principale — tente aussi le slug jumeau si non trouvé
  const mainSlug =
    slug in SESSION_SIBLINGS                                       ? slug :
    Object.values(SESSION_SIBLINGS).some(v => v.siblingSlug === slug) ? Object.keys(SESSION_SIBLINGS).find(k => SESSION_SIBLINGS[k].siblingSlug === slug)! : slug;

  const formation = await prisma.formation.findUnique({
    where: { slug: mainSlug, isActive: true },
    include: includeCount,
  });

  if (!formation) notFound();

  const fmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Porto-Novo" });
  const now = instant();
  const session = await lireSession(mainSlug);
  const fin = finInscriptions(formation.dateDebut, session);
  const richContent = FORMATION_RICH_CONTENT[mainSlug] ?? {};

  // Construction des sessions si des variantes existent
  const config = SESSION_SIBLINGS[mainSlug];
  let sessions: import("./FormationForm").FormationSession[] | undefined;

  if (config) {
    const sibling = await prisma.formation.findUnique({
      where: { slug: config.siblingSlug, isActive: true },
      include: includeCount,
    });

    const mainPlaces = Math.max(0, formation.placesMax - formation._count.inscriptions);
    const siblingPlaces = sibling ? Math.max(0, sibling.placesMax - sibling._count.inscriptions) : 0;

    sessions = [
      {
        formationId:    formation.id,
        label:          config.label,
        icon:           config.icon,
        badge:          config.badge,
        dateDebut:      fmt.format(formation.dateDebut),
        dateFin:        fmt.format(formation.dateFin),
        lieu:           `${config.label} · ${formation.lieu}`,
        prixFCFA:       formation.prixFCFA,
        placesRestantes: mainPlaces,
        terminee:       formation.dateDebut.getTime() <= now,
      },
      ...(sibling ? [{
        formationId:    sibling.id,
        label:          config.siblingLabel,
        icon:           config.siblingIcon,
        dateDebut:      fmt.format(sibling.dateDebut),
        dateFin:        fmt.format(sibling.dateFin),
        lieu:           `${config.siblingLabel} · ${sibling.lieu}`,
        prixFCFA:       sibling.prixFCFA,
        placesRestantes: siblingPlaces,
        terminee:       sibling.dateDebut.getTime() <= now,
      }] : []),
    ];
  }

  const placesRestantes = Math.max(0, formation.placesMax - formation._count.inscriptions);
  const dureeJours = Math.max(
    1,
    Math.round((formation.dateFin.getTime() - formation.dateDebut.getTime()) / 86_400_000) + 1
  );

  return (
    <FormationForm
      formation={{
        id: formation.id,
        titre: formation.titre,
        description: formation.description ?? "",
        dateDebut: fmt.format(formation.dateDebut),
        dateFin: fmt.format(formation.dateFin),
        lieu: formation.lieu,
        prixFCFA: formation.prixFCFA,
        placesRestantes,
        terminee: fin <= now,
        dureeJours,
        // Uniquement les dates : le lien de visioconférence n'est jamais envoyé à la page publique
        enLigne: session?.enLigne ?? false,
        seances: session?.seances.map((s) => ({ date: dateSeance(s), titre: s.titre })),
        cloture: session?.cloture ? dateHeure(session.cloture) : undefined,
        sessions,
        succes: sp.succes === "1",
        echec: sp.echec === "1",
        attente: sp.attente === "1",
        reference: sp.ref ?? "",
        ...richContent,
      }}
    />
  );
}
