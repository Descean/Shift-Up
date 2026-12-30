/**
 * lib/salle-video.ts — Moteur de la salle vidéo des formations.
 *
 * Seul fichier (avec components/formations/SalleVideo.tsx) qui connaît Daily, le service qui transporte
 * l'image et le son. Pour passer un jour à un serveur vidéo de SHIFT UP, il suffit de réécrire ces deux fichiers.
 *
 * Les salles sont privées : on n'y entre qu'avec un jeton délivré ici, au nom de la personne.
 */
const API = "https://api.daily.co/v1";

export const salleConfiguree = () => Boolean(process.env.DAILY_API_KEY);

export type AccesSalle = { moteur: "daily"; url: string; jeton: string };

async function daily(chemin: string, corps?: unknown) {
  const r = await fetch(`${API}${chemin}`, {
    method: corps ? "POST" : "GET",
    headers: { Authorization: `Bearer ${process.env.DAILY_API_KEY}`, "Content-Type": "application/json" },
    body: corps ? JSON.stringify(corps) : undefined,
    cache: "no-store",
  });
  return { ok: r.ok, statut: r.status, x: (await r.json().catch(() => ({}))) as Record<string, unknown> };
}

type Salle = { url?: string; privacy?: string; config?: { exp?: number; max_participants?: number } };

/** Crée la salle privée si elle n'existe pas, ou la met à jour si la fin ou le nombre de places ont changé. */
async function assurerSalle(nom: string, places: number, expiration: number): Promise<string> {
  const properties = {
    exp: expiration, eject_at_room_exp: true,
    max_participants: places,
    enforce_unique_user_ids: true, // un même accès ne sert qu'à une personne à la fois
    enable_knocking: false, enable_chat: true, enable_people_ui: true, enable_hand_raising: true,
    enable_screenshare: true, enable_prejoin_ui: true,
    start_video_off: true, start_audio_off: true, // économise la connexion des participants
    lang: "fr",
  };
  const lue = await daily(`/rooms/${nom}`);
  const s = lue.x as Salle;
  if (lue.ok && s.url && s.privacy === "private" && s.config?.exp === expiration && s.config?.max_participants === places) return s.url;
  if (!lue.ok && lue.statut !== 404) throw new Error(`Daily, lecture de la salle : ${lue.statut} ${JSON.stringify(lue.x)}`);

  const ecrite = await daily(lue.ok ? `/rooms/${nom}` : "/rooms", { ...(lue.ok ? {} : { name: nom }), privacy: "private", properties });
  if (ecrite.ok) return String((ecrite.x as Salle).url);
  // Deux personnes entrées au même instant : l'autre demande vient de créer la salle
  const relue = await daily(`/rooms/${nom}`);
  if (relue.ok) return String((relue.x as Salle).url);
  throw new Error(`Daily, création de la salle : ${ecrite.statut} ${JSON.stringify(ecrite.x)}`);
}

export async function ouvrirSalle({ slug, places, finSalle, finAcces, personne }: {
  slug: string; places: number;
  /** Fin de la dernière séance, marge comprise (ms) : la salle disparaît ensuite. */
  finSalle: number;
  /** Fin de l'accès de cette personne (ms). */
  finAcces: number;
  personne: { id?: string; nom: string; formateur: boolean };
}): Promise<AccesSalle> {
  const nom = `shiftup-${slug}`.slice(0, 100);
  const url = await assurerSalle(nom, places, Math.floor(finSalle / 1000));
  const r = await daily("/meeting-tokens", {
    properties: {
      room_name: nom, user_name: personne.nom.slice(0, 60), ...(personne.id ? { user_id: personne.id.slice(0, 36) } : {}),
      is_owner: personne.formateur, exp: Math.floor(finAcces / 1000), eject_at_token_exp: true,
      start_video_off: !personne.formateur, start_audio_off: !personne.formateur, lang: "fr",
    },
  });
  if (!r.ok || typeof r.x.token !== "string") throw new Error(`Daily, jeton : ${r.statut} ${JSON.stringify(r.x)}`);
  return { moteur: "daily", url, jeton: r.x.token };
}
