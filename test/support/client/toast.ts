import { screen, within } from "@testing-library/react";

export function toastRegion() {
  return screen.getByRole("region", { name: "通知" });
}

export async function findToast(message: string | RegExp) {
  const region = await screen.findByRole("region", { name: "通知" });
  return within(region).findByText(message);
}
