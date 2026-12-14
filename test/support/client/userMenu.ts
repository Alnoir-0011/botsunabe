import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect } from "vitest";

// 名前で探さないのは、トリガーの名前が表示名に左右され、テストごとに変わるため
function findTrigger() {
  const trigger = document.querySelector<HTMLElement>('button[aria-haspopup="menu"]');
  if (!trigger) {
    throw new Error("ヘッダーにユーザーメニューのトリガーがありません");
  }
  return trigger;
}

// pointerdown と mousedown ではなく click で開くのは、Base UI のトリガーが mousedown のあとに
// フレームを待って開き、jsdom ではそれを待つ手段が増えるため。click は Enter や Space の操作でも
// 発火するので、キーボードで開く経路と同じ処理を通る
export async function openUserMenu() {
  if (!screen.queryByRole("menu")) {
    fireEvent.click(findTrigger());
  }
  return screen.findByRole("menu");
}

// メニューが開いている間は、外側が支援技術から隠れ、ロールでトーストを探せないため、先に閉じる
export async function closeUserMenu() {
  if (screen.queryByRole("menu")) {
    fireEvent.click(findTrigger());
  }
  await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
}

// 同期にしているのは、時計を止めたテストで waitFor 系の待ちが終わらないため。メニューは先に openUserMenu で開いておく
export function chooseMenuItem(name: string) {
  fireEvent.click(screen.getByRole("menuitem", { name }));
}

export async function logOut() {
  await openUserMenu();
  chooseMenuItem("ログアウト");
}
