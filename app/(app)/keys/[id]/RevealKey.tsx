"use client";
import { useState } from "react";
import { revealKeyAction } from "@/app/actions";

export default function RevealKey({ id, last4 }: { id: number; last4: string }) {
  const [key, setKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <span className="row" style={{ display: "inline-flex", gap: 8 }}>
      <code>{key ?? `••••${last4}`}</code>
      {key ? (
        <>
          <button type="button" onClick={async () => { await navigator.clipboard.writeText(key); setCopied(true); }}>{copied ? "Đã chép" : "Chép"}</button>
          <button type="button" onClick={() => { setKey(null); setCopied(false); }}>Ẩn</button>
        </>
      ) : (
        <button type="button" onClick={async () => setKey(await revealKeyAction(id))}>Hiện key</button>
      )}
    </span>
  );
}
