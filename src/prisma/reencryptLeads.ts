import { ENCRYPTED_FIELDS } from "../repository/leadRepository";
import { leadCrypto } from "../utils/leadCrypto";
import { prisma } from "./prismaClient";

/**
 * Rotação de chave (ADR-19): recifra com LEAD_ENCRYPTION_KEY_ID tudo que está
 * em outra chave. Rode com as duas chaves em LEAD_ENCRYPTION_KEYS e só depois
 * remova a antiga. Idempotente.
 */
export async function reencryptLeads(): Promise<number> {
  const crypto = leadCrypto();
  const current = `v1:${crypto.currentKeyId}:`;
  let updated = 0;
  for (const row of await prisma.lead.findMany()) {
    const data: Record<string, string> = {};
    for (const field of ENCRYPTED_FIELDS) {
      const value = row[field];
      if (value && !value.startsWith(current)) data[field] = crypto.encrypt(field, crypto.decrypt(field, value));
    }
    if (Object.keys(data).length === 0) continue;
    // biome-ignore lint/nursery/noAwaitInLoop: script sequencial, executado à mão.
    await prisma.lead.update({ where: { id: row.id }, data });
    updated++;
  }
  return updated;
}

if (require.main === module) {
  reencryptLeads()
    .then((updated) => {
      // biome-ignore lint/suspicious/noConsole: saída do script.
      console.log(`${updated} leads recifrados`);
      process.exit(0);
    })
    .catch((error) => {
      // biome-ignore lint/suspicious/noConsole: saída do script.
      console.error(error);
      process.exit(1);
    });
}
