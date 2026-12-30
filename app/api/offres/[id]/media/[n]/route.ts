/**
 * GET /api/offres/<id>/media/<n>  — n-ième image de l'offre, réduite et marquée : l'original ne sort pas du serveur
 * GET /api/offres/<id>/media/video — vidéo de présentation (lien de lecture d'une heure)
 * Public si l'offre est publiée ; sinon réservé à son auteur et à la Direction.
 */
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { estDirection } from "@/lib/roles";
import { genreFichier, imagePage } from "@/lib/apercu";
import { decouperLien, lienLecture, lireFichier } from "@/lib/fichiers";
import { offrePublique, offresDe } from "@/lib/offres";

export const maxDuration = 60;

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string; n: string }> }) {
  const { id, n } = await params;
  let o = await offrePublique(id);
  const publique = Boolean(o);
  if (!o) {
    const s = await getServerSession(authOptions);
    if (!s?.user?.id) return new NextResponse(null, { status: 404 });
    [o] = await offresDe({ id, ...(estDirection(s.user.role) ? {} : { apporteurId: s.user.id }) });
    if (!o) return new NextResponse(null, { status: 404 });
  }
  if (n === "video") {
    const l = o.complement.video ? decouperLien(o.complement.video.url) : null;
    const u = l ? await lienLecture(l.bucket, l.path, 3600) : null;
    return u ? NextResponse.redirect(u, 302) : new NextResponse(null, { status: 404 });
  }
  const m = /^\d{1,2}$/.test(n) ? o.complement.medias[Number(n)] : undefined;
  const f = m ? await lireFichier(m.url) : null;
  const image = f ? await imagePage(f.octets, genreFichier(m!.nom, f.type), 1).catch(() => null) : null;
  if (!image) return new NextResponse(null, { status: 404 });
  return new NextResponse(new Uint8Array(image), { headers: { "Content-Type": "image/jpeg", "Cache-Control": publique ? "public, max-age=3600, s-maxage=86400" : "private, no-store" } });
}
