import { describe, expect, it } from "@jest/globals";
import { isPublicAddress, resolvePublicPage } from "./publicUrl";

describe("capture target guard (SSRF, #39)", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.18.0.5", "192.168.0.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "nada"])(
    "blocks %s",
    (address) => expect(isPublicAddress(address)).toBe(false)
  );
  it.each(["93.184.216.34", "172.32.0.1", "2606:4700::1111"])("allows %s", (address) => expect(isPublicAddress(address)).toBe(true));

  it.each([
    ["https://site.com", "https://evil.com"],
    ["https://site.com", "//evil.com/x"],
    ["https://site.com", "http://site.com"],
    ["https://site.com", "file:///etc/passwd"],
    ["https://site.com", "https://user:pass@site.com/"],
    ["http://127.0.0.1", "/"],
    ["http://[::1]", "/"],
    ["http://2130706433", "/"],
    ["file:///etc", "/passwd"],
  ])("refuses %s + %s", async (site, path) => {
    await expect(resolvePublicPage(site, path)).rejects.toMatchObject({ status: 400 });
  });
});
