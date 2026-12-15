"use client";
import { useEffect, useState } from "react";
import { useHub } from "./HubContext";
import BlockGrid from "./BlockGrid";
import TodayView from "./TodayView";

// Sur téléphone, l'accueil ouvre la vue « Aujourd'hui » ; le tableau complet reste à un bouton.
function usePhone() {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 640px)");
    const on = () => setPhone(m.matches);
    on(); m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return phone;
}

export default function ModulePage({ id }: { id: string }) {
  const hub = useHub();
  const phone = usePhone();
  const [full, setFull] = useState(false);
  useEffect(() => { try { setFull(sessionStorage.getItem("hub:full") === "1"); } catch { /* stockage indisponible */ } }, []);
  useEffect(() => { hub.setPage(id); hub.setEditing(false); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (hub.page !== id) return null;
  if (id === "accueil" && phone && !full && !hub.editing) {
    return <TodayView onFull={() => { setFull(true); try { sessionStorage.setItem("hub:full", "1"); } catch { /* rien */ } }} />;
  }
  return (
    <>
      {id === "accueil" && phone && full && (
        <button onClick={() => { setFull(false); try { sessionStorage.removeItem("hub:full"); } catch { /* rien */ } }} className="mb-3 w-full rounded-xl border border-line-2 min-h-11 text-sm text-ink-2">‹ Vue « Aujourd&apos;hui »</button>
      )}
      <BlockGrid />
    </>
  );
}
