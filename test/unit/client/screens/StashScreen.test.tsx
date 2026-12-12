import { createMemoryHistory } from "@tanstack/react-router";
import { logInAs } from "@test/client/authClient.ts";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "@/client/App.tsx";
import { createAppRouter } from "@/client/router.ts";

async function renderAt(path: string) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(<App router={router} />);
  await screen.findByRole("heading", { level: 1, name: "手札置き場" });
  return router;
}

const loginButtons = () => screen.queryAllByRole("button", { name: /でログイン/ });

describe("手札置き場", () => {
  it("ログイン中は、ログインのボタンを出さない", async () => {
    logInAs("Taro");

    await renderAt("/");

    expect(loginButtons()).toEqual([]);
  });

  it("失敗していなければ、何も伝えない", async () => {
    logInAs("Taro");

    await renderAt("/");

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
