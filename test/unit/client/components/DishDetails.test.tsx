import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DishDetails } from "@/client/components/DishDetails.tsx";
import { buildDishContents } from "@/worker/pot/dish-contents.ts";

const renderDish = (
  parts: { concept: string; coreFeatures: string[]; yamiPoint: string },
  Heading?: "h2" | "h3",
) =>
  render(
    <DishDetails
      Heading={Heading}
      dish={{ title: "名前", tagline: "一言", ...parts, contents: buildDishContents(parts) }}
    />,
  );

const headings = (level: number) =>
  screen.queryAllByRole("heading", { level }).map((heading) => heading.textContent);

describe("一品の中身", () => {
  const parts = { concept: "構想の文", coreFeatures: ["機能A", "機能B"], yamiPoint: "闇の文" };

  it("構想、主な機能、闇ポイントを、名前の1つ下の見出しで出す", () => {
    renderDish(parts);

    expect(headings(3)).toEqual(["構想", "主な機能", "闇ポイント"]);
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "機能A",
      "機能B",
    ]);
  });

  it("名前が h3 のときは、h4 で出す", () => {
    renderDish(parts, "h3");

    expect(headings(4)).toEqual(["構想", "主な機能", "闇ポイント"]);
  });

  it("文の中の改行を、改行として出す", () => {
    const { container } = renderDish({ ...parts, concept: "1行目\n2行目" });

    expect(container.querySelectorAll("br")).toHaveLength(1);
  });

  it("無害化されていない contents でも、リンクと画像は出さない", () => {
    const { container } = render(
      <DishDetails
        dish={{
          title: "名前",
          tagline: "一言",
          ...parts,
          contents: "[リンク](https://example.com) ![画像](https://example.com/a.png)",
        }}
      />,
    );

    expect(screen.getByText("リンク")).toBeInTheDocument();
    expect(container.querySelector("a, img")).toBeNull();
  });

  it("リンク、画像、HTML、記法は、ただの文字として出す", () => {
    const text = "[リンク](https://example.com) ![画像](x.png) <b>太字</b> # **強調**";

    const { container } = renderDish({ ...parts, concept: text });

    expect(screen.getByText(text)).toBeInTheDocument();
    expect(container.querySelector("a, img, b, strong")).toBeNull();
    expect(headings(3)).toHaveLength(3);
  });
});
