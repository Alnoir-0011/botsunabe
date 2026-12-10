import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "./App.tsx";

describe("App", () => {
  it("アプリ名を見出しに表示する", () => {
    render(<App />);

    expect(screen.getByRole("heading", { level: 1, name: "没鍋" })).toBeInTheDocument();
  });
});
