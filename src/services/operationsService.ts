import { prisma } from "../prisma/prismaClient";
import { cachedJson } from "../utils/cachedJson";
import { Exception } from "../utils/exception";
import { type ActiveAlert, readActiveAlerts } from "./alertmanagerClient";
import { checkHealth, type HealthCheck } from "./healthCheck";
import { operationStatus } from "./operationStatus";
import { type Container, readPortainer } from "./portainerClient";

const CACHE_SECONDS = 30;
const OBJECT_ID = /^[a-f\d]{24}$/i;

async function readIntegration<T>(read: () => Promise<T>) {
  try {
    return { status: "available" as const, data: await read() };
  } catch (error) {
    const status = error instanceof Exception && error.status === 503 ? "not_configured" : "unavailable";
    return { status, data: null };
  }
}

const normalizeName = (name: string) => (name.startsWith("/") ? name.slice(1) : name);

function linkAlerts(
  alerts: ActiveAlert[],
  stackNames: Set<string>,
  containerNames: Set<string>,
  project?: { id: string; title: string }
) {
  return alerts
    .filter(
      ({ labels }) =>
        (project &&
          (labels.project_id === project.id || labels.project === project.id || labels.project === project.title)) ||
        [labels.stack, labels.compose_project].some((name) => name && stackNames.has(name)) ||
        [labels.container, labels.container_name].some((name) => name && containerNames.has(normalizeName(name)))
    )
    .map(({ labels, startsAt }) => ({
      name: labels.alertname,
      severity: labels.severity ?? null,
      startsAt,
    }));
}

function describeOperation(
  containers: Container[],
  alerts: ReturnType<typeof linkAlerts>,
  health: HealthCheck,
  missingContainers: string[],
  expectedContainerDown = false
) {
  return {
    status: operationStatus({
      states: containers.map(({ state }) => state),
      expectedContainerDown,
      health,
      activeAlert: alerts.length > 0,
    }),
    containers,
    alerts,
    health,
    missingContainers,
  };
}

async function loadOverview(ownerId: string) {
  const [projects, portainer, alertmanager] = await Promise.all([
    prisma.project.findMany({
      where: { ownerId },
      select: {
        id: true,
        title: true,
        stackName: true,
        containerNames: true,
        healthUrl: true,
      },
      orderBy: { title: "asc" },
    }),
    readIntegration(readPortainer),
    readIntegration(readActiveAlerts),
  ]);
  const inventory = portainer.data?.containers ?? [];
  const activeAlerts = alertmanager.data ?? [];
  const linkedStacks = new Set<string>();
  const projectViews = await Promise.all(
    projects.map(async (project) => {
      const { id, title, stackName, healthUrl } = project;
      const expected = new Set((project.containerNames ?? []).map(normalizeName));
      const containers = inventory.filter(
        (container) =>
          (stackName && container.stackName === stackName) || container.names.some((name) => expected.has(name))
      );
      const stackNames = new Set(stackName ? [stackName] : []);
      for (const container of containers) {
        if (container.stackName) stackNames.add(container.stackName);
      }
      for (const name of stackNames) linkedStacks.add(name);
      const names = new Set([...expected, ...containers.flatMap((container) => container.names)]);
      const missing = portainer.data
        ? [...expected].filter((name) => !containers.some((container) => container.names.includes(name)))
        : [];
      const expectedDown =
        missing.length > 0 ||
        containers.some(
          ({ names: aliases, state }) => state === "stopped" && aliases.some((name) => expected.has(name))
        );
      const alerts = linkAlerts(activeAlerts, stackNames, names, project);
      return {
        id,
        title,
        stackName,
        ...describeOperation(containers, alerts, await checkHealth(healthUrl), missing, expectedDown),
      };
    })
  );
  const unassignedStacks = (portainer.data?.stacks ?? [])
    .filter((name) => !linkedStacks.has(name))
    .map((name) => {
      const containers = inventory.filter(({ stackName }) => stackName === name);
      const alerts = linkAlerts(
        activeAlerts,
        new Set([name]),
        new Set(containers.flatMap((container) => container.names))
      );
      return {
        name,
        ...describeOperation(containers, alerts, "not_configured", []),
      };
    });
  return {
    checkedAt: new Date().toISOString(),
    integrations: {
      infrastructure: portainer.status,
      alertmanager: alertmanager.status,
    },
    projects: projectViews,
    unassignedStacks,
  };
}

export async function getOperationsOverview(ownerId: string, refresh: boolean) {
  if (!OBJECT_ID.test(ownerId)) throw new Exception("ID de owner inválido", 400);
  const overview = await cachedJson(`operations:overview:${ownerId}`, CACHE_SECONDS, () => loadOverview(ownerId), refresh);
  // Fora do cache: ligar ou desligar "ignorar" vale na leitura seguinte.
  const ignored = await prisma.project.findMany({ where: { ownerId, ignoreAttention: true }, select: { id: true } });
  const ignoredIds = new Set(ignored.map(({ id }) => id));
  return { ...overview, projects: overview.projects.map((project) => ({ ...project, ignored: ignoredIds.has(project.id) })) };
}
