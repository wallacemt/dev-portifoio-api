import { prisma } from "./prismaClient";
import { SERVICE_USD_PRICES } from "./serviceUsdPrices";

/**
 * Preenche `priceMinUsd` e `priceMaxUsd` dos serviços já cadastrados, pelo `sId`.
 * Sem `--aplicar` só mostra o que faria. Idempotente.
 */
export async function fillServiceUsdPrices(apply: boolean): Promise<string[]> {
  const rows = await prisma.service.findMany();
  const report: string[] = [];
  for (const [sId, prices] of Object.entries(SERVICE_USD_PRICES)) {
    const row = rows.find((service) => service.sId === sId);
    if (!row) {
      report.push(`${sId}: não encontrado`);
      continue;
    }
    if (row.priceMinUsd === prices.priceMinUsd && row.priceMaxUsd === prices.priceMaxUsd) continue;
    report.push(`${sId}: USD ${prices.priceMinUsd} a ${prices.priceMaxUsd}${apply ? " gravado" : " (simulação)"}`);
    if (!apply) continue;
    // `updatedAt` vai junto para o Prisma não mudar a data do serviço.
    // biome-ignore lint/nursery/noAwaitInLoop: script sequencial, executado à mão.
    await prisma.service.update({ where: { id: row.id }, data: { ...prices, updatedAt: row.updatedAt } });
  }
  return report;
}

if (require.main === module) {
  const apply = process.argv.includes("--aplicar");
  fillServiceUsdPrices(apply)
    .then((report) => {
      // biome-ignore lint/suspicious/noConsole: saída do script.
      console.log(report.join("\n") || "Nada a preencher.");
      // biome-ignore lint/suspicious/noConsole: saída do script.
      if (!apply) console.log("Nada foi gravado. Use --aplicar para gravar.");
      process.exit(0);
    })
    .catch((error) => {
      // biome-ignore lint/suspicious/noConsole: saída do script.
      console.error(error);
      process.exit(1);
    });
}
