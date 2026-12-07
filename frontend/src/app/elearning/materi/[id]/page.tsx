import MateriWorkspace from "@/components/elearning/MateriWorkspace";

export const dynamic = "force-dynamic";

export default async function ElearningMateriPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <MateriWorkspace materiId={Number(id)} />;
}
