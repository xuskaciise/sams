import { describe, expect, it } from "vitest";
import { addToAssets } from "./read-images";

const PNG = "data:image/png;base64,iVBORw0KGgo=";

describe("addToAssets", () => {
  it("puts images under assets/ and renames duplicates", () => {
    const { assets, added, capped } = addToAssets(
      [{ name: "assets/logo.png", content: PNG }],
      [
        { name: "logo.png", content: PNG },
        { name: "logo.png", content: PNG },
        { name: "hero.jpg", content: PNG },
      ]
    );
    expect(assets.map((a) => a.name)).toEqual(["assets/logo.png", "assets/logo-2.png", "assets/logo-3.png", "assets/hero.jpg"]);
    expect(added).toEqual(["assets/logo-2.png", "assets/logo-3.png", "assets/hero.jpg"]);
    expect(capped).toBe(false);
  });

  it("stops at the image limit", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ name: `p${i}.png`, content: PNG }));
    const { assets, added, capped } = addToAssets([], many);
    expect(assets).toHaveLength(15);
    expect(added).toHaveLength(15);
    expect(capped).toBe(true);
  });
});
