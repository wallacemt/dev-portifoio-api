import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { OwnerRepository } from "../repository/ownerRepository";
import type { OwnerDataRequest } from "../types/owner";
import { AuthService } from "./authService";

afterEach(() => {
  jest.restoreAllMocks();
});

const owner: OwnerDataRequest = {
  name: "Ana Maria",
  email: "ana@example.com",
  password: "senha-de-teste",
  about: "Texto de apresentação",
  occupation: "Dev",
};

function setup(exists: boolean) {
  jest.spyOn(OwnerRepository.prototype, "exists").mockResolvedValue(exists);
  const byEmail = jest.spyOn(OwnerRepository.prototype, "findByEmail").mockResolvedValue(null);
  const create = jest.spyOn(OwnerRepository.prototype, "createOwner").mockResolvedValue({ id: "novo" } as never);
  return { byEmail, create };
}

describe("AuthService.registerOwner", () => {
  it("cadastra a primeira conta", async () => {
    const { create } = setup(false);
    await expect(new AuthService().registerOwner({ ...owner })).resolves.toEqual({ id: "novo" } as never);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("com um owner, recusa sem consultar o e-mail nem gravar", async () => {
    const { byEmail, create } = setup(true);
    await expect(new AuthService().registerOwner({ ...owner })).rejects.toMatchObject({ status: 403, message: "Cadastro fechado" });
    expect(byEmail).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });
});
