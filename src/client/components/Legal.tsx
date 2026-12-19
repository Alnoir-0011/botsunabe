import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { FixedActionBar } from "./FixedActionBar.tsx";

export function LegalArticle({
  title,
  id,
  children,
}: {
  title: string;
  id?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="mt-8 scroll-mt-4">
      <h2 className="text-lg font-bold">{title}</h2>
      {children}
    </section>
  );
}

export function LegalText({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-sm leading-relaxed">{children}</p>;
}

export function LegalList({ children }: { children: ReactNode }) {
  return <ol className="mt-2 list-decimal space-y-2 pl-6 text-sm leading-relaxed">{children}</ol>;
}

export function LegalBullets({ children }: { children: ReactNode }) {
  return <ul className="mt-2 list-disc space-y-1 pl-6 text-sm leading-relaxed">{children}</ul>;
}

export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="underline">
      {children}
    </a>
  );
}

export function LegalDocument({
  title,
  intro,
  enactedOn,
  children,
}: {
  title: string;
  intro: ReactNode;
  enactedOn: string;
  children: ReactNode;
}) {
  return (
    <>
      <h1 className="font-display text-2xl">{title}</h1>
      <p className="mt-2 text-xs text-ink/70">制定日: {enactedOn}</p>
      <LegalText>{intro}</LegalText>
      {children}
      <p className="mt-8 text-right text-sm">以上</p>
      <div aria-hidden="true" className="h-24" />
      <FixedActionBar>
        <Link
          to="/"
          className="block rounded-2xl bg-accent py-4 text-center text-xl font-bold text-accent-ink hover:brightness-110"
        >
          トップへ戻る
        </Link>
      </FixedActionBar>
    </>
  );
}
