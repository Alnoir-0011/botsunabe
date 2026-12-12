import { Toast } from "@base-ui/react/toast";

export type ToastData = { shownCount: number };

// Provider の中の hook（Toast.useToastManager）だけにしないのは、画面の外（通信のハンドラーなど）から出せないため
export const toastManager = Toast.createToastManager<ToastData>();

const autoCloseMs = 6000;

type ToastKind = "success" | "info" | "error";

let shownCount = 0;

export const loggedOutMessage = "ログアウトしました。";

// id の集合を持つのは、Base UI の toastManager に表示中の一覧を取る手段がないため。
// 自動で消えた id が残っても、閉じ済みの id への close は何も起こさないので害はない
const shownIds = new Set<string>();

function toastId(kind: ToastKind, message: string) {
  return `${kind}:${message}`;
}

// id を毎回ランダムにしないのは、同じメッセージが重なって何個も出るため。
// 同じ id のまま add だけにしないのは、Base UI が中身と消えるまでの時間だけを更新し、
// 要素の作り直し、並び順（最新を先頭）、出現の演出、上限の再計算を行わないため。
// 先に close してから add し、同じ id の要素が React に使い回されないよう、出すたびに変わる shownCount を key に使う
function show(kind: ToastKind, message: string) {
  const isError = kind === "error";
  const id = toastId(kind, message);
  toastManager.close(id);
  shownIds.add(id);
  shownCount += 1;
  toastManager.add({
    id,
    data: { shownCount },
    type: kind,
    description: message,
    // エラーを自動で消さないのは、読み終える前に消えるおそれがあるため
    timeout: isError ? 0 : autoCloseMs,
    priority: isError ? "high" : "low",
  });
}

const toast = {
  success: (message: string) => show("success", message),
  info: (message: string) => show("info", message),
  error: (message: string) => show("error", message),
};

export function useToast() {
  return toast;
}

export function closeToast(kind: ToastKind, message: string) {
  toastManager.close(toastId(kind, message));
}

export function closeAllToasts() {
  toastManager.close();
  shownIds.clear();
}

// 合図の ref を使わないのは、複数のファイルにまたがる可変フラグが、ユーザー ID が変わる順序に依存して壊れやすいため
export function closeAllToastsExcept(kind: ToastKind, message: string) {
  const keptId = toastId(kind, message);
  for (const id of shownIds) {
    if (id !== keptId) {
      toastManager.close(id);
      shownIds.delete(id);
    }
  }
}
