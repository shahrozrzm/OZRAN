import { Errors } from "./api-errors";

/** Largest JSON body a route accepts, unless it says otherwise. */
export const MAX_JSON = 512 * 1024;

/**
 * The body as text, refused as soon as it is larger than `max` bytes. A declared length is checked before anything is
 * read; without one (a chunked request) the bytes are counted as they arrive, so a huge body is never held in memory.
 */
export async function readBody(req: Request, max: number, message = "Request too large"): Promise<string> {
  const declared = req.headers?.get("content-length");
  if (declared !== null && declared !== undefined && Number(declared) > max) throw Errors.badRequest(message);
  if (!req.body) return "";
  if (declared && Number(declared) >= 0) {
    const text = await req.text();
    if (text.length > max) throw Errors.badRequest(message);
    return text;
  }
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let size = 0, text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > max) { await reader.cancel().catch(() => {}); throw Errors.badRequest(message); }
    text += decoder.decode(value, { stream: true });
  }
}
