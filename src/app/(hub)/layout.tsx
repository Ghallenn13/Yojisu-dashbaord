import { redirect } from "next/navigation";
import { getUser } from "@/lib/session";
import { HubProvider } from "@/components/HubContext";
import AppShell from "@/components/AppShell";

export default async function HubLayout({ children }: { children: React.ReactNode }) {
  const user = await getUser();
  if (!user) redirect("/login");
  return (
    <HubProvider user={user}>
      <AppShell>{children}</AppShell>
    </HubProvider>
  );
}
