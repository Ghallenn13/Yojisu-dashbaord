import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { kvGet } from "@/lib/store";
import { DEFAULT_COMPANY, type Company } from "@/lib/company";
import { ticketFileName, ticketPdf } from "@/lib/ticketPdf";
import type { Ticket } from "@/lib/connectors/zelty";
import type { PrintOptions } from "@/lib/ticketPrint";

/** Duplicata en PDF (format ticket de caisse) : le ticket retrouvé + détaillé ou sans détail. */
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const { ticket, options } = (await req.json().catch(() => ({}))) as { ticket?: Ticket; options?: PrintOptions };
  if (!ticket?.ref || !Array.isArray(ticket.lines)) return NextResponse.json({ error: "Ticket invalide" }, { status: 400 });
  const saved = await kvGet<Partial<Company>>("company", {});
  const company = { ...DEFAULT_COMPANY, ...Object.fromEntries(Object.entries(saved).filter(([, v]) => v)) } as Company;
  const opts: PrintOptions = { detailed: options?.detailed !== false, label: String(options?.label ?? "").slice(0, 80), customer: String(options?.customer ?? "").slice(0, 80) };
  const pdf = await ticketPdf(ticket, company, opts);
  const name = ticketFileName(ticket, opts.detailed);
  return new NextResponse(Buffer.from(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="ticket.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`, "Cache-Control": "no-store" },
  });
}
