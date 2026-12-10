"use client";
import { useState } from "react";
import type { Block } from "@/lib/blocks";
import { useHub } from "../HubContext";

export default function NoteBlock({ block }: { block: Block }) {
  const hub = useHub();
  const [text, setText] = useState(block.text ?? "");
  return (
    <textarea
      aria-label={block.title}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== block.text && hub.updateBlock(block.id, { text })}
      placeholder="Écris ici…"
      className="w-full h-full resize-none bg-transparent text-sm leading-relaxed text-ink-2 outline-none"
    />
  );
}
