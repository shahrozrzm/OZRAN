import "server-only";
import { rateLimit } from "@/lib/server/rate-limit-memory";
import { sharedRateLimit } from "@/lib/server/rate-limit";
import { sendOps } from "./alerts";

/**
 * A message to staff that something waits for them, on the operations channels (Telegram, e-mail to the admins). These
 * channels are outside OZRAN: `lines` must hold numbers, categories and links, never a person's name or words.
 * At most `perHour` of one kind go out, for everyone together; the queue itself has no such limit. Returns whether a
 * channel took the message.
 */
export async function staffMessage(kind: string, perHour: number, lines: (string | null | undefined)[]): Promise<boolean> {
  const window = [`${kind}-staff`, perHour, 3_600_000] as const;
  const { allowed, remaining } = (await sharedRateLimit(...window)) ?? rateLimit(...window);
  if (!allowed) return false;
  return sendOps([...lines, remaining === 0 ? "No more messages of this kind in this hour. New ones are in the queue." : null].filter(Boolean).join("\n"));
}
