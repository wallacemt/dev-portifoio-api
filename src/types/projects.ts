import type { z } from "zod";
import type { projectFilterSchema } from "../validations/projectValidation";
import type { Skill } from "./skills";

export interface CreateProject {
  title: string;
  description: string;
  techs: string[];
  screenshots: string[];
  deployment?: string | null;
  landing?: string | null;
  backend?: string | null;
  frontend?: string | null;
  videos?: string[];
  previewImage: string;
  logoUrl?: string | null;
  stackName?: string | null;
  containerNames?: string[];
  healthUrl?: string | null;
  lastUpdate: Date;
  ownerId: string;
}

export type UpdateProjec = Partial<CreateProject>;

export interface Project {
  id: string;
  lastUpdate: Date | null;
  ownerId: string;
  title: string;
  description: string;
  techs: string[];
  screenshots: string[];
  deployment?: string | null;
  landing?: string | null;
  /** Captura da landing, feita pela API; nunca vem do formulário. */
  landingImage?: string | null;
  backend?: string | null;
  frontend?: string | null;
  videos: string[];
  /** Deprecated: mirrors videos[0], kept for API backward compatibility. See ProjectService.withLegacyPreviewVideoUrl. */
  previewVideoUrl?: string | null;
  previewImage: string;
  logoUrl?: string | null;
  createdAt: Date;
}

export interface ProjectWithSkills extends Project {
  skills: Skill[];
}

export type ProjectFilter = z.infer<typeof projectFilterSchema>;

export interface ProjectWhere {
  ownerId: string;
  activate?: boolean;
  techs?: { has: string };
  OR?: [
    { title: { contains: string; mode: "insensitive" } },
    { description: { contains: string; mode: "insensitive" } }
  ];
}
