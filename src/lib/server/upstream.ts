import "server-only";
import { ProviderError } from "@/lib/market/http";
import { ApiError } from "./api";

/** Maps provider failures to an honest 502 that names the provider. */
export async function upstream<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ProviderError) {
      throw new ApiError(502, "UPSTREAM_ERROR", `${e.provider} is unavailable (${e.message})`, { provider: e.provider });
    }
    throw e;
  }
}
