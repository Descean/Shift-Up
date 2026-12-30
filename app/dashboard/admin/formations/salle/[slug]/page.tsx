import { notFound } from "next/navigation";
import prisma from "@/lib/prisma";
import EntreeFormateur from "./EntreeFormateur";

export const dynamic = "force-dynamic";

/** Entrée du formateur dans la salle vidéo (accès réservé à la Direction par proxy.ts et par l'API). */
export default async function PageSalle({ params }: { params: Promise<{ slug: string }> }) {
  const f = await prisma.formation.findUnique({ where: { slug: (await params).slug }, select: { slug: true, titre: true } });
  if (!f) notFound();
  return <EntreeFormateur slug={f.slug} titre={f.titre} />;
}
