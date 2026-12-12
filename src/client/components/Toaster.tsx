import { Toast } from "@base-ui/react/toast";
import { type ToastData, toastManager } from "../lib/toast.ts";

const maxVisibleToasts = 3;

function ToastList() {
  const { toasts } = Toast.useToastManager<ToastData>();
  // toasts の並びのまま描かないのは、Base UI が新しいものを先頭に持つため、新しいものが一番上に出てしまうため
  return toasts.toReversed().map((toast) => (
    <Toast.Root
      key={`${toast.id}:${toast.data?.shownCount}`}
      toast={toast}
      hidden={toast.limited}
      className="flex items-start gap-3 rounded bg-ink px-4 py-3 text-sm text-surface shadow-lg data-[type=error]:border-l-8 data-[type=error]:border-surface data-[type=error]:font-bold motion-safe:transition-opacity motion-safe:duration-200 data-starting-style:opacity-0 data-ending-style:opacity-0"
    >
      <Toast.Content className="flex min-w-0 flex-1 items-start gap-3">
        <Toast.Description className="min-w-0 flex-1 text-pretty break-words [word-break:auto-phrase]" />
        <Toast.Close
          className="shrink-0 underline"
          // 見た目の文字を「閉じる」のままにして aria-label でメッセージを含めるのは、複数のトーストが出ているとき、読み上げで閉じるボタンを見分けられなくなるため
          aria-label={
            typeof toast.description === "string" ? `${toast.description}を閉じる` : undefined
          }
        >
          閉じる
        </Toast.Close>
      </Toast.Content>
    </Toast.Root>
  ));
}

export function Toaster() {
  return (
    <Toast.Provider toastManager={toastManager} limit={maxVisibleToasts}>
      <Toast.Portal>
        <Toast.Viewport
          aria-label="通知"
          // 上端に付けないのは、狭い画面で、ヘッダーのユーザー名とログアウトを覆うため
          className="fixed inset-x-4 top-14 z-10 ml-auto flex max-w-sm flex-col gap-2"
        >
          <ToastList />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  );
}
