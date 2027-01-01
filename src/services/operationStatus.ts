import type { HealthCheck } from "./healthCheck";
import type { Container } from "./portainerClient";

export function operationStatus({
  states,
  expectedContainerDown,
  health,
  activeAlert,
}: {
  states: Container["state"][];
  expectedContainerDown: boolean;
  health: HealthCheck;
  activeAlert: boolean;
}): "online" | "degraded" | "offline" | "unknown" {
  if (expectedContainerDown || (states.length && states.every((state) => state === "stopped"))) return "offline";
  if (states.some((state) => state !== "running") || health === "failing" || activeAlert) return "degraded";
  if (states.length || health === "passing") return "online";
  return "unknown";
}
