import { Link } from "@tanstack/react-router";

export function LegalLinks() {
  return (
    <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 text-xs text-ink/70">
      <nav aria-label="規約とポリシー" className="flex gap-4">
        <Link to="/terms" className="underline">
          利用規約
        </Link>
        <Link to="/privacy" className="underline">
          プライバシーポリシー
        </Link>
      </nav>
      <p>© botsunabe</p>
    </div>
  );
}
