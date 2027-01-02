import { expect, it, spyOn } from "bun:test";
import { ProjectRepository } from "../repository/projectRepository";
import { projectSchemaOptional } from "../validations/projectValidation";
import { ProjectService } from "./projectService";

const PRIVATE_FIELDS = /umamiWebsiteId|stackName|containerNames|healthUrl|ignoreAttention|privad[ao]|example.com\/health/;

it("mantém a configuração de operações fora da listagem pública", async () => {
  const ownerId = "685b41be6ba068f5fbe56d71";
  const project: Awaited<ReturnType<ProjectRepository["findAllProjects"]>>[number] = {
    id: "project",
    title: "Projeto",
    description: "Descrição do projeto",
    ownerId,
    techs: [],
    screenshots: [],
    previewImage: "https://example.com/preview.jpg",
    videos: [],
    createdAt: new Date(),
    lastUpdate: null,
    deployment: null,
    landing: null,
    landingImage: null,
    backend: null,
    frontend: null,
    logoUrl: null,
    activate: true,
    umamiWebsiteId: "umami-privado",
    stackName: "stack-privada",
    containerNames: ["container-privado"],
    healthUrl: "https://example.com/health",
    ignoreAttention: true,
  };
  const find = spyOn(ProjectRepository.prototype, "findAllProjects").mockResolvedValue([project]);
  const count = spyOn(ProjectRepository.prototype, "countProjects").mockResolvedValue(1);
  const skills = spyOn(ProjectRepository.prototype, "findHabilitiesWhereProject").mockResolvedValue([]);
  try {
    const result = await new ProjectService().findAllProjects(ownerId, { page: 1, limit: 10, orderBy: "asc" }, "pt");
    expect(result.projects[0]?.id).toBe(project.id);
    expect(JSON.stringify(result)).not.toMatch(PRIVATE_FIELDS);
  } finally {
    skills.mockRestore();
    count.mockRestore();
    find.mockRestore();
  }
});

it("permite limpar os campos privados e preserva os campos omitidos", () => {
  expect(
    projectSchemaOptional.parse({
      stackName: "",
      containerNames: [],
      healthUrl: null,
    })
  ).toEqual({
    stackName: null,
    containerNames: [],
    healthUrl: null,
  });
  expect(projectSchemaOptional.parse({})).toEqual({});
  expect(
    projectSchemaOptional.safeParse({
      healthUrl: "https://user:password@example.com",
    }).success
  ).toBe(false);
});
