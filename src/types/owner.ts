import type { z } from 'zod';
import type { ownerSchemaOptional } from '../validations/ownerValidations';

export interface OwnerDataRequest {
  name: string;
  email: string;
  password: string;
  avatar?: string;
  about: string;
  occupation: string;
  birthDate: Date;
  cvLinkPT?: string;
  cvLinkEN?: string;
}

export type OwnerDataOptionalRequest = z.infer<typeof ownerSchemaOptional>;

export interface OwnerHero {
  tagline: string | null;
  availability: {
    status: string;
    openTo: string[];
    availableFrom?: Date | null;
  };
  heroHighlight: {
    before: string;
    after: string;
    projectId?: string | null;
    caption: string | null;
  } | null;
  manifesto: string | null;
  responseTimeHours: number;
}

export interface OwnerDataResponse {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
  about: string;
  occupation: string;
  birthDate: Date;
  cvLinkPT: string | null;
  cvLinkEN: string | null;
  token?: string;
}

export interface OwnerAnalysisResponse {
  projectsCount: number;
  skillsCount: number;
  formationsCount: number;
  servicesCount: number;
}
