"use client";

import { useEffect, useState, type ReactNode } from "react";
import "./FictionNotice.css";
import { runNoticeTimer } from "./fictionNoticeTimer.js";

export function FictionNotice({ children }: { children: ReactNode }) {
  const [dismissed, setDismissed] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (dismissed) return;
    return leaving
      ? runNoticeTimer(500, () => setDismissed(true))
      : runNoticeTimer(6000, () => setLeaving(true));
  }, [leaving, dismissed]);

  if (dismissed) return children;
  return <main className={`fiction-notice${leaving ? " fiction-notice-leaving" : ""}`} aria-labelledby="fiction-notice-title">
    <div className="fiction-notice-copy">
      <h1 id="fiction-notice-title">本作品はフィクションです。</h1>
      <p>登場する人物・団体・出来事などは架空であり、<br className="fiction-notice-line-break" />実在するものとは関係ありません。</p>
      <button type="button" onClick={() => setLeaving(true)} disabled={leaving}>{leaving ? "準備中…" : "続ける"}</button>
    </div>
  </main>;
}
