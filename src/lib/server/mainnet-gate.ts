import "server-only";
import { publicEnv, type NetworkId } from "@/lib/env";
import { isServiceOpen, type MainnetService } from "@/lib/mainnet-services";
import { ApiError, Errors } from "./api-errors";

/** Refuses a request to a service that is not open on Mainnet. Call before building or relaying anything for it. */
export function assertServiceOpen(service: MainnetService, network: NetworkId = "mainnet") {
  if (isServiceOpen(service, network)) return;
  if (!publicEnv.mainnetEnabled) throw Errors.forbidden("Mainnet is disabled on this deployment");
  throw new ApiError(403, "SERVICE_CLOSED", "This service is not open on Mainnet yet", { service });
}
