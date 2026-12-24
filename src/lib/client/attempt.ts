"use client";
import { toast } from "sonner";

/** Runs what a button does and says so when it fails, instead of leaving the person to think that it worked (BUG-032). */
export async function attempt(action: () => Promise<unknown>): Promise<boolean> {
  try {
    await action();
    return true;
  } catch (e) {
    toast.error((e as Error).message);
    return false;
  }
}
