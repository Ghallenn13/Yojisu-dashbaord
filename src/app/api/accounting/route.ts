import { getUser } from "@/lib/session";
import { connected } from "@/lib/env";
import { buildAccountingXlsx } from "@/lib/accounting";

// Le premier export d'un mois télécharge ses tickets depuis Zelty (≈ 1 requête/s) : on laisse le temps.
export const maxDuration = 300;

export async function GET(req: Request) {
  const user = await getUser();
  if (!user) return new Response("Non connecté", { status: 401 });
  if (!connected.zelty()) return new Response("Zelty pas encore connecté", { status: 503 });
  const month = new URL(req.url).searchParams.get("month") ?? "";
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return new Response("Mois invalide", { status: 400 });
  try {
    const { buffer, filename } = await buildAccountingXlsx(month);
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="export-comptable-${month}.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return new Response(e instanceof Error ? e.message : "Export impossible", { status: 500 });
  }
}
