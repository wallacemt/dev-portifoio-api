import type { Prisma } from "@prisma/client";
import { prisma } from "../prisma/prismaClient";
import type { CertificationInput } from "../validations/badgesValidation";

export class CertificationRepository {
  async findAllCertifications(ownerId: string, filters: Prisma.certificationWhereInput = {}) {
    return await prisma.certification.findMany({ where: { ...filters, ownerId } });
  }

  async findById(certificationId: string) {
    return await prisma.certification.findUnique({
      where: { id: certificationId },
    });
  }

  async addCertification(certification: CertificationInput) {
    return await prisma.certification.create({
      data: { ...certification },
    });
  }

  async updateCertification(certification: CertificationInput, certificationId: string) {
    return await prisma.certification.update({
      where: { id: certificationId },
      data: { ...certification },
    });
  }

  async deleteCertification(certificationId: string) {
    return await prisma.certification.delete({
      where: { id: certificationId },
    });
  }
}
