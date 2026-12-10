import type { ReactNode } from "react";

type Props = {
  title: string;
  children?: ReactNode;
};

export function Screen({ title, children }: Props) {
  return (
    <>
      <h1 className="font-display text-2xl">{title}</h1>
      {children}
    </>
  );
}
