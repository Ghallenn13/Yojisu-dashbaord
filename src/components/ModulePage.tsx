"use client";
import { useEffect } from "react";
import { useHub } from "./HubContext";
import BlockGrid from "./BlockGrid";

export default function ModulePage({ id }: { id: string }) {
  const hub = useHub();
  useEffect(() => { hub.setPage(id); hub.setEditing(false); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (hub.page !== id) return null;
  return <BlockGrid />;
}
