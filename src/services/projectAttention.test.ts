import { afterEach, expect, it, mock } from "bun:test";
import { prisma } from "../prisma/prismaClient";
import { AdminOverviewService } from "./adminOverviewService";
import { ProjectService } from "./projectService";

const ownerId = "685b41be6ba068f5fbe56d71";
const originals = [prisma.project.updateMany, prisma.project.findMany, prisma.owner.findUnique, prisma.certification.findMany, prisma.lead.aggregate, prisma.review.aggregate, prisma.translation.aggregate, prisma.translation.count] as const;

afterEach(() => {
  const [updateMany, findMany, findOwner, certifications, leads, reviews, aggregate, count] = originals;
  Object.assign(prisma.project, { updateMany, findMany });
  Object.assign(prisma.owner, { findUnique: findOwner });
  Object.assign(prisma.certification, { findMany: certifications });
  Object.assign(prisma.lead, { aggregate: leads });
  Object.assign(prisma.review, { aggregate: reviews });
  Object.assign(prisma.translation, { aggregate, count });
});

it("ignorar grava só a marca, sem mexer na data de atualização", async () => {
  const updateMany = mock().mockResolvedValue({ count: 1 });
  Object.assign(prisma.project, { updateMany });
  const id = "111111111111111111111111";
  expect(await new ProjectService().setIgnoreAttention(id, ownerId, true)).toEqual({ id, ignoreAttention: true });
  expect(updateMany).toHaveBeenCalledWith({ where: { id, ownerId }, data: { ignoreAttention: true } });
  updateMany.mockResolvedValue({ count: 0 });
  await expect(new ProjectService().setIgnoreAttention(id, ownerId, true)).rejects.toThrow("Projeto não encontrado");
});

it("projeto ignorado sai das pendências e das falhas de tradução", async () => {
  const projects = [
    { id: "a", title: "Ativo", activate: true, deployment: null, screenshots: [], umamiWebsiteId: null },
    { id: "b", title: "Parado", activate: true, deployment: null, screenshots: [], umamiWebsiteId: null, ignoreAttention: true },
  ];
  const aggregate = mock().mockResolvedValue({ _count: 0, _max: {} });
  Object.assign(prisma.project, { findMany: mock((args: { where: { ignoreAttention?: boolean } }) => Promise.resolve(args.where.ignoreAttention ? [{ id: "b" }] : projects)) });
  Object.assign(prisma.owner, { findUnique: mock().mockResolvedValue({}) });
  Object.assign(prisma.certification, { findMany: mock().mockResolvedValue([]) });
  Object.assign(prisma.lead, { aggregate });
  Object.assign(prisma.review, { aggregate });
  Object.assign(prisma.translation, { aggregate, count: mock().mockResolvedValue(0) });

  const overview = await new AdminOverviewService().getOverview(ownerId);
  expect(overview.projects).toMatchObject({
    total: 2,
    active: 2,
    ignored: [{ id: "b", title: "Parado" }],
    withoutDeployment: [{ id: "a", title: "Ativo" }],
    withoutScreenshots: [{ id: "a", title: "Ativo" }],
  });
  expect(aggregate).toHaveBeenCalledWith(expect.objectContaining({ where: { status: "failed", OR: [{ entity: { not: "project" } }, { entityId: { notIn: ["b"] } }] } }));
});
