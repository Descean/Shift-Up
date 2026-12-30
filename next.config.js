/**
 * next.config.js — Configuration Next.js de SHIFT UP
 *
 * Ce fichier configure :
 *  1. Les en-têtes HTTP de sécurité (Article 20 Code du Numérique Bénin,
 *     Référentiel de sécurité ANSSI/CRIET) — appliqués sur TOUTES les routes.
 *  2. Les domaines d'images autorisés (Supabase, Google, GitHub avatars).
 *  3. Les packages Prisma/bcrypt marqués comme externes côté serveur.
 *
 * ─── EN-TÊTES DE SÉCURITÉ ────────────────────────────────────────────────────
 *
 * Strict-Transport-Security (HSTS)
 *   → Force le navigateur à utiliser HTTPS pendant 1 an (max-age=31536000).
 *   → includeSubDomains : s'applique aussi aux sous-domaines (api., www., etc.).
 *   → preload : autorise l'inscription dans la liste de préchargement HSTS des navigateurs.
 *
 * Content-Security-Policy (CSP)
 *   → Restreint les origines des scripts, styles, images, fonts, iframes.
 *   → 'self' = uniquement notre propre domaine.
 *   → Les domaines tiers (Google Fonts, CDN FontAwesome, Stripe, FedaPay) sont
 *     explicitement autorisés et ne peuvent pas être remplacés par des injections.
 *   → Protège contre les attaques XSS (Cross-Site Scripting).
 *
 * X-Content-Type-Options: nosniff
 *   → Empêche le navigateur de deviner le type MIME d'un fichier.
 *   → Protège contre les attaques de type "MIME sniffing".
 *
 * Clickjacking : directive CSP « frame-ancestors 'self' » (remplace X-Frame-Options).
 *
 * Referrer-Policy: strict-origin-when-cross-origin
 *   → Envoie le referrer complet pour les requêtes same-origin.
 *   → Pour les requêtes cross-origin, envoie uniquement l'origine (pas le chemin).
 *   → Limite la fuite d'URLs internes vers des sites tiers.
 *
 * Permissions-Policy
 *   → Désactive les APIs sensibles non utilisées (caméra, microphone, géolocalisation).
 *   → Principe de moindre privilège (Article 21 Code du Numérique).
 */

// Politique de sécurité du contenu. « video » : ajoute le service vidéo Daily, pour les pages de la salle seulement.
const DAILY = ["daily.co", "dailywebrtc.com", "dailywebrtc.net"];
const csp = (video = false) => [
  // Scripts : notre domaine + Google (Analytics) + Stripe + hCaptcha
  `script-src 'self' 'unsafe-inline' https://*.googletagmanager.com https://*.google-analytics.com https://js.stripe.com https://hcaptcha.com https://*.hcaptcha.com https://*.brevo.com${video ? ` blob: ${DAILY.map((d) => `https://*.${d}`).join(" ")}` : ""}`,
  // Styles : notre domaine + Google Fonts + hCaptcha
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://hcaptcha.com https://*.hcaptcha.com https://*.brevo.com",
  // Images : notre domaine + Google Analytics + Supabase + data: URIs (SVG inline)
  "img-src 'self' data: https://*.google-analytics.com https://*.googletagmanager.com https://*.google.com https://*.supabase.co https://lh3.googleusercontent.com https://*.brevo.com",
  // Fonts : notre domaine + Google Fonts + fonts gstatic pour PDF invoices
  "font-src 'self' https://fonts.gstatic.com https://*.brevo.com",
  // Connexions fetch/WebSocket : notre domaine + APIs externes
  `connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://*.google.com https://*.supabase.co https://api.fedapay.com https://sandbox-api.fedapay.com https://hcaptcha.com https://*.hcaptcha.com https://*.brevo.com wss://*.brevo.com${video ? ` https://*.pluot.blue ${DAILY.map((d) => `https://*.${d} wss://*.${d}`).join(" ")}` : ""}`,
  // Iframes : Stripe + hCaptcha + documents du stockage (lecture des PDF dans l'espace monteur)
  "frame-src 'self' https://*.supabase.co https://js.stripe.com https://hooks.stripe.com https://hcaptcha.com https://*.hcaptcha.com https://*.brevo.com",
  // Sons : notes vocales servies par le stockage
  "media-src 'self' blob: https://*.supabase.co",
  ...(video ? ["worker-src 'self' blob:"] : []),
  // Toute ressource non couverte : uniquement notre domaine
  "default-src 'self'",
  // Bloque les formulaires qui soumettent vers des sites tiers non listés
  "form-action 'self'",
  // Bloque l'inclusion de notre site dans un iframe externe
  "frame-ancestors 'self'",
].join("; ");

/** @type {import('next').NextConfig} */
const nextConfig = {
  // ── Configuration des images distantes autorisées ──────────────────────────
  images: {
    remotePatterns: [
      { hostname: "lh3.googleusercontent.com" },   // avatars Google OAuth
      { hostname: "avatars.githubusercontent.com" }, // avatars GitHub OAuth
      { hostname: "*.supabase.co" },                 // images/fichiers Supabase Storage
    ],
  },

  // ── Packages Node.js à ne pas bundler côté serveur ────────────────────────
  // Prisma et bcryptjs utilisent des binaires natifs — doivent rester externes.
  // (déplacé hors de experimental depuis Next.js 15)
  serverExternalPackages: ["@prisma/client", "bcryptjs", "@react-pdf/renderer", "pdfjs-dist", "@napi-rs/canvas", "mammoth"],

  // Polices et tables de caractères de pdf.js, lues sur disque pour l'aperçu des livrables et l'analyse des dossiers
  outputFileTracingIncludes: {
    "/api/livrables/**": ["./node_modules/pdfjs-dist/standard_fonts/**", "./node_modules/pdfjs-dist/cmaps/**"],
    "/api/prestations/**": ["./node_modules/pdfjs-dist/standard_fonts/**", "./node_modules/pdfjs-dist/cmaps/**"],
    "/api/admin/prestations/**": ["./node_modules/pdfjs-dist/standard_fonts/**", "./node_modules/pdfjs-dist/cmaps/**"],
  },

  // ── En-têtes de sécurité HTTP ─────────────────────────────────────────────
  // Appliqués à toutes les routes (source: "/(.*)" = pattern regex catch-all).
  // Comptes apporteur d'affaires et étudiant retirés : la plateforme se concentre sur le montage de dossiers
  async redirects() {
    return [
      { source: "/services-apporteurs/:path*", destination: "/travailler-avec-nous", permanent: false },
      { source: "/devenir-monteur", destination: "/travailler-avec-nous", permanent: false },
      { source: "/dashboard/apporteur/:path*", destination: "/dashboard", permanent: false },
      { source: "/dashboard/etudiant/:path*", destination: "/dashboard", permanent: false },
      { source: "/dashboard/apporteur", destination: "/dashboard", permanent: false },
      { source: "/dashboard/etudiant", destination: "/dashboard", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        // Applique les en-têtes à TOUTES les routes du site
        source: "/(.*)",
        headers: [

          // ── HSTS : Force HTTPS pour 1 an ──────────────────────────────────
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains; preload",
          },

          // ── CSP : Politique de sécurité du contenu ────────────────────────
          // Chaque directive est une règle d'autorisation par type de ressource.
          {
            key: "Content-Security-Policy",
            value: csp(),
          },

          // ── Empêche le sniffing MIME ───────────────────────────────────────
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },

          // Clickjacking : géré par « frame-ancestors 'self' » dans la CSP ci-dessus
          // (X-Frame-Options et X-XSS-Protection retirés : le premier contredisait la CSP,
          // le second est obsolète et ignoré par les navigateurs actuels).

          // ── Politique de référent : limite la fuite d'URLs internes ────────
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },

          // ── Désactive les APIs sensibles non utilisées ────────────────────
          // Principe de moindre privilège — Art. 21 Code du Numérique Bénin
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(self https://js.stripe.com)",
          },
        ],
      },
      // Pages de la salle vidéo : la caméra, le micro et le partage d'écran y sont permis, ainsi que
      // le service vidéo. Le lien personnel ne part vers aucun autre site (no-referrer).
      ...["/ma-formation/:jeton", "/dashboard/admin/formations/salle/:slug"].map((source) => ({
        source,
        headers: [
          { key: "Content-Security-Policy", value: csp(true) },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=(self https://js.stripe.com)" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      })),
    ];
  },
};

module.exports = nextConfig;
