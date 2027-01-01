import { z } from "zod";
import { env } from "../env";
import { Exception } from "../utils/exception";

const stackSchema = z.array(
  z.object({
    Name: z.string().min(1),
    EndpointId: z.number().int(),
  })
);

const containerSchema = z.array(
  z.object({
    Names: z.array(z.string().min(1)).min(1),
    State: z.enum(["created", "running", "paused", "restarting", "removing", "exited", "dead"]),
    Status: z.string().min(1),
    Labels: z.record(z.string()).nullish(),
  })
);

function containerState({ State, Status }: z.infer<typeof containerSchema>[number]) {
  if (State === "restarting") return "restarting";
  if (State !== "running") return "stopped";
  if (Status.includes("(unhealthy)")) return "unhealthy";
  if (Status.includes("(health: starting)")) return "starting";
  return "running";
}

export async function readPortainer() {
  const { CMS_API_URL: base, CMS_API_KEY: token, CMS_ENVIRONMENT_ID: endpoint } = env;
  if (!(base && token && endpoint)) throw new Exception("Portainer não configurado", 503);
  try {
    const id = Number(endpoint);
    if (!Number.isSafeInteger(id) || id < 1) throw new Error("ID de ambiente inválido");
    const options = {
      method: "GET",
      headers: { "X-API-Key": token },
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    } as const;
    const [stacks, containers] = await Promise.all([
      fetch(new URL("/api/stacks", base), options),
      fetch(new URL(`/api/endpoints/${id}/docker/containers/json?all=1`, base), options),
    ]);
    if (!(stacks.ok && containers.ok)) throw new Error("Falha na leitura do inventário");
    const [stackRows, containerRows] = await Promise.all([stacks.json(), containers.json()]);
    return {
      stacks: stackSchema
        .parse(stackRows)
        .filter((row) => row.EndpointId === id)
        .map((row) => row.Name),
      containers: containerSchema.parse(containerRows).map((row) => ({
        names: row.Names.map((name) => (name.startsWith("/") ? name.slice(1) : name)),
        stackName: row.Labels?.["com.docker.compose.project"] ?? null,
        state: containerState(row),
      })),
    };
  } catch {
    throw new Exception("Portainer indisponível", 502);
  }
}

export type Container = Awaited<ReturnType<typeof readPortainer>>["containers"][number];
