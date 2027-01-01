import { describe, expect, it } from "bun:test";
import swaggerJSDoc from "swagger-jsdoc";
import { swaggerOptions } from "./swaggerConfiguration";

describe("documentação OpenAPI", () => {
  it("lê todos os arquivos sem erro de YAML", () => {
    const spec = swaggerJSDoc({ ...swaggerOptions, failOnErrors: true });
    expect(spec).toHaveProperty(["paths", "/operations/private/overview"]);
  });
});
