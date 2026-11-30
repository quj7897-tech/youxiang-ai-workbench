import { notFound } from "next/navigation";
import catalog from "@/lib/bestsellers/catalog.json";
import TemplateStudio from "@/components/bestsellers/TemplateStudio";
export default async function Page({ params, searchParams }: { params: Promise<{ templateId: string }>; searchParams: Promise<{ project?: string }> }) {
  const { templateId } = await params;
  const query = await searchParams;
  if (!catalog.some(t => t.id === templateId)) notFound();
  return <TemplateStudio initialTemplateId={templateId} projectId={query.project} />;
}
