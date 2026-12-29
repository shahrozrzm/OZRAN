"use client";
import { useEffect } from "react";
import { reportError } from "@/components/providers/error-reporter";
import { isFileLoadError, reloadOnce } from "@/lib/client/file-load-error";

/** Last-resort error page if the root layout itself fails. No providers are available here, so it is plain and English. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const file = isFileLoadError(error);
  useEffect(() => { if (!(file && reloadOnce())) reportError(error); }, [error, file]);
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100dvh", display: "grid", placeItems: "center", background: "#07080a", color: "#eceef2", fontFamily: "system-ui, sans-serif", textAlign: "center", padding: 24 }}>
        <div>
          <h1 style={{ fontSize: 22, marginBottom: 8 }}>OZRAN is temporarily unavailable</h1>
          <p style={{ color: "#9098a6", fontSize: 14 }}>Your funds and keys are never held by OZRAN; nothing was signed. Please try again.</p>
          {error.digest && <p style={{ color: "#626a78", fontSize: 11, fontFamily: "monospace" }}>Ref {error.digest}</p>}
          <button onClick={file ? () => location.reload() : reset} style={{ marginTop: 16, padding: "10px 18px", borderRadius: 12, border: "1px solid #333", background: "#14171c", color: "#eceef2", cursor: "pointer" }}>Try again</button>
        </div>
      </body>
    </html>
  );
}
