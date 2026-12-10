import { notFound, redirect } from "next/navigation";
import ModulePage from "@/components/ModulePage";
import { getModule } from "@/lib/modules";
import { getUser } from "@/lib/session";
import { canSee } from "@/lib/auth";

export default async function Page({ params }: { params: Promise<{ module: string }> }) {
  const { module } = await params;
  const mod = getModule(module);
  if (!mod || module === "accueil") notFound();
  const user = await getUser();
  if (!user || !canSee(user.role, module)) redirect("/");
  return <ModulePage id={module} />;
}
