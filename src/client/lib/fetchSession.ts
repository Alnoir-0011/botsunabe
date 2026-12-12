import { authClient } from "./authClient.ts";
import { SessionCheckError } from "./SessionCheckError.ts";

// 失敗を未ログインの null にしないのは、通信の失敗で、ログインしている人を /login へ移してしまうため
export async function fetchSession() {
  const result = await authClient.getSession().catch(() => {
    throw new SessionCheckError();
  });
  if (result.error) {
    throw new SessionCheckError();
  }
  return result.data;
}
