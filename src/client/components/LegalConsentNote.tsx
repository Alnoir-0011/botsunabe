type Props = {
  // 押すボタンの名前。省くと、ログインの案内の文になる
  action?: string;
};

// ルーターの Link にしないのは、別のタブで開くため。参加や鍋を開く操作の途中で、入力した内容のある画面から離れない
export function LegalConsentNote({ action }: Props) {
  return (
    <p className="text-center text-xs text-ink/70">
      {action ? `「${action}」を押すと、` : "ログインすると、"}
      <a href="/terms" target="_blank" rel="noopener" className="underline">
        利用規約
      </a>
      と
      <a href="/privacy" target="_blank" rel="noopener" className="underline">
        プライバシーポリシー
      </a>
      に同意したものとみなします。
    </p>
  );
}
