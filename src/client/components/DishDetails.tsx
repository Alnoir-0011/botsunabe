import Markdown from "react-markdown";
import type { DishView } from "../../shared/pot-view.ts";

// 実食（S-06）と鍋の記録（S-10）で、一品の中身を同じ見た目にするための部品。
// 見出しの階層を呼び出し側が決めるのは、S-06 は1品だけ、S-10 は見出しの下に複数の一品が並ぶため
export function DishDetails({ dish, Heading = "h2" }: { dish: DishView; Heading?: "h2" | "h3" }) {
  const Sub = Heading === "h2" ? "h3" : "h4";
  return (
    <>
      <Heading className="mt-1 break-words text-2xl font-bold">{dish.title}</Heading>
      <p className="mt-1 break-words">{dish.tagline}</p>
      {/* 許す要素を絞るのは、札の文が AI を通って混ざるため。記号はサーバーで無害化しているが、画面でもリンクと画像を出さない */}
      <Markdown
        allowedElements={["h2", "p", "ul", "li", "br"]}
        unwrapDisallowed
        components={{
          h2: ({ children }) => <Sub className="mt-4 font-bold">{children}</Sub>,
          p: ({ children }) => <p className="mt-1 break-words">{children}</p>,
          ul: ({ children }) => <ul className="mt-1 list-disc pl-5">{children}</ul>,
          li: ({ children }) => <li className="break-words">{children}</li>,
        }}
      >
        {dish.contents}
      </Markdown>
    </>
  );
}
