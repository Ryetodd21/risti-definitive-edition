import { notFound } from "next/navigation";
import MateriWorkspace from "@/components/elearning/MateriWorkspace";

export const dynamic = "force-dynamic";

export default async function ElearningMateriPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const materiId = Number(id);
  if (!/^\d+$/.test(id) || !Number.isSafeInteger(materiId) || materiId <= 0) {
    notFound();
  }
  return <MateriWorkspace materiId={materiId} />;
}
