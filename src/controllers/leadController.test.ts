import { afterEach, describe, expect, it, jest } from "@jest/globals";
import type { Request, Response } from "express";
import { LeadRepository } from "../repository/leadRepository";
import { LeadController } from "./leadController";

const ownerId = "685b41be6ba068f5fbe56d71";
const leadId = "685b41be6ba068f5fbe56d72";
const missingId = "685b41be6ba068f5fbe56d73";
const otherOwnerLeadId = "685b41be6ba068f5fbe56d74";
const failedId = "685b41be6ba068f5fbe56d75";
const controller = new LeadController();

function responseRecorder() {
  const status = jest.fn();
  const json = jest.fn();
  const response = { status, json } as unknown as Response;
  status.mockReturnValue(response);
  return { response, status, json };
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe("Status dos contatos", () => {
  it("limpa seenAt ao marcar um contato como não lido e mantém o formato da rota individual", async () => {
    const update = jest.spyOn(LeadRepository.prototype, "update").mockResolvedValue(true);
    jest.spyOn(LeadRepository.prototype, "findById").mockResolvedValue({ id: leadId, status: "new", seenAt: null } as Awaited<
      ReturnType<LeadRepository["findById"]>
    >);

    const { response, status, json } = responseRecorder();
    await controller.updateStatus({ params: { id: leadId }, userId: ownerId, body: { status: "new" } } as unknown as Request, response);
    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith({ message: "Lead atualizado com sucesso", lead: { id: leadId, status: "new", seenAt: null } });
    expect(update).toHaveBeenCalledWith(leadId, ownerId, expect.objectContaining({ status: "new", seenAt: null }));
  });

  it("devolve o resultado por ID, inclusive para contato inexistente ou de outro dono", async () => {
    const update = jest.spyOn(LeadRepository.prototype, "update").mockImplementation((id, owner) => {
      if (id === failedId) return Promise.reject(new Error("falha simulada"));
      return Promise.resolve(id === leadId && owner === ownerId);
    });
    const read = jest.spyOn(LeadRepository.prototype, "findById").mockResolvedValue(null);

    const { response, status, json } = responseRecorder();
    const body = { ids: [missingId, leadId, otherOwnerLeadId, failedId], status: "new" };
    await controller.updateBatchStatus({ userId: ownerId, body } as Request, response);
    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith({
      results: [
        { id: missingId, ok: false, status: 404, error: "Lead não encontrado" },
        { id: leadId, ok: true },
        { id: otherOwnerLeadId, ok: false, status: 404, error: "Lead não encontrado" },
        { id: failedId, ok: false, status: 500, error: "Erro ao atualizar o lead" },
      ],
    });
    expect(update).toHaveBeenCalledTimes(4);
    for (const id of [missingId, leadId, otherOwnerLeadId, failedId]) {
      expect(update).toHaveBeenCalledWith(id, ownerId, expect.objectContaining({ status: "new", seenAt: null }));
    }
    expect(read).not.toHaveBeenCalled();
  });

  it("rejeita lotes inválidos antes de gravar", async () => {
    const update = jest.spyOn(LeadRepository.prototype, "update").mockResolvedValue(true);

    const invalidBodies = [
      { ids: [], status: "seen" },
      { ids: Array.from({ length: 51 }, (_, index) => index.toString(16).padStart(24, "0")), status: "seen" },
      { ids: ["inválido"], status: "seen" },
      { ids: [leadId], status: "seen", archivedReason: "spam" },
    ];
    await Promise.all(
      invalidBodies.map(async (body) => {
        const { response, status } = responseRecorder();
        await controller.updateBatchStatus({ userId: ownerId, body } as Request, response);
        expect(status).toHaveBeenCalledWith(400);
      })
    );
    expect(update).not.toHaveBeenCalled();
  });
});
