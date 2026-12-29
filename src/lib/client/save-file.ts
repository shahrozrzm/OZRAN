/**
 * Gives the person a file made on this page. The browser inside a wallet app on an iPhone ignores such downloads without a
 * word, so there the share sheet ("Save to Files") is used when it takes the file (BUG-107).
 */
export async function saveFile(name: string, body: string | Blob, type: string): Promise<void> {
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  if (apple && typeof navigator.canShare === "function") {
    const files = [new File([body], name, { type: type.split(";")[0] })];
    if (navigator.canShare({ files })) {
      try { await navigator.share({ files }); return; } catch (e) { if ((e as Error).name === "AbortError") return; }
    }
  }
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  // Safari and Firefox read the file after the click: taken away at once, nothing is saved.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
