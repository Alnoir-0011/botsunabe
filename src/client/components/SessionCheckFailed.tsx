export function SessionCheckFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="mt-4 space-y-3">
      <p role="alert">ログイン状態を確認できませんでした。</p>
      <button type="button" className="underline" onClick={onRetry}>
        もう一度確認する
      </button>
    </div>
  );
}
