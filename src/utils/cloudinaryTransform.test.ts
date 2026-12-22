import { describe, expect, it } from "@jest/globals";
import { optimizeCloudinary, originalCloudinary } from "./cloudinaryTransform";

const RAW = "https://res.cloudinary.com/x/image/upload/v1/a.png";

describe("cloudinaryTransform (#93)", () => {
  it("applies the transform once, however many times the URL was re-saved", () => {
    const once = optimizeCloudinary(RAW) as string;
    expect(once).toContain("f_webp/v1/a.png");
    expect(optimizeCloudinary(once)).toBe(once);
    expect(originalCloudinary(once.replace("/upload/", "/upload/q_auto:low/c_scale,w_1200/f_webp/"))).toBe(RAW);
  });

  it("leaves other hosts and empty values alone", () => {
    expect(optimizeCloudinary("https://exemplo.com/a.png")).toBe("https://exemplo.com/a.png");
    expect(optimizeCloudinary(null)).toBeNull();
  });
});
