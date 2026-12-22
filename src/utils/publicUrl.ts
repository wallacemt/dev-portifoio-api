import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { Exception } from "./exception";

const blocked = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3],
] as const) {
  blocked.addSubnet(network, prefix, "ipv4");
}
// Só 2000::/3 é unicast global; o resto (::1, fc00::/7, fe80::/10, ::ffff:…) fica de fora.
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) return !blocked.check(address, "ipv4");
  return isIP(address) === 6 && globalV6.check(address, "ipv6");
}

/**
 * Resolve `path` dentro do site e recusa outra origem ou host interno (SSRF).
 *
 * ponytail: o Chromium resolve o DNS de novo e segue redirects, então isto não
 * cobre rebinding. A barreira final é a rede do container browserless, que não
 * deve alcançar os serviços internos (docs/ops/vps.md).
 */
export async function resolvePublicPage(site: string, path: string): Promise<string> {
  let base: URL;
  let page: URL;
  try {
    base = new URL(site);
    page = new URL(path, base);
  } catch {
    throw new Exception("Endereço inválido", 400);
  }
  if (!["http:", "https:"].includes(page.protocol) || page.origin !== base.origin || page.username || page.password) {
    throw new Exception("A captura só abre páginas do próprio projeto", 400);
  }
  const addresses = await lookup(page.hostname.replace(/^\[|\]$/g, ""), { all: true }).catch(() => []);
  if (addresses.length === 0) throw new Exception("O endereço do projeto não foi encontrado", 400);
  if (!addresses.every(({ address }) => isPublicAddress(address))) {
    throw new Exception("O endereço do projeto não é público", 400);
  }
  return page.href;
}
