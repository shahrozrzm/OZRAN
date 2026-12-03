import { ok, route } from "@/lib/server/api";
import { providerHealth } from "@/lib/market";

export const GET = route(async () => ok({ providers: providerHealth() }));
