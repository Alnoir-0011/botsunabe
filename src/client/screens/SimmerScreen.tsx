import type { PotView } from "../../shared/pot-view.ts";
import { RoundHeader } from "../components/RoundHeader.tsx";
import { Spinner } from "../components/Spinner.tsx";

export type SimmerView = Extract<PotView, { stage: "simmer" }>;

export function SimmerScreen({ view }: { view: SimmerView }) {
  const { seasoning, round, rounds, simmer } = view;
  return (
    <>
      <RoundHeader seasoning={seasoning.decided.seasoning} round={round.number} rounds={rounds} />
      <div className="mt-4 rounded-3xl bg-panel px-4 py-6">
        <img
          src="/top-illustration.svg"
          alt=""
          width="480"
          height="530"
          className="mx-auto h-44 w-auto motion-safe:animate-pulse"
        />
      </div>
      {simmer.burnt ? (
        <p role="alert" className="mt-6 text-center text-xl font-bold">
          うまく煮込めませんでした。
        </p>
      ) : (
        <>
          <p
            role="status"
            className="mt-6 flex items-center justify-center gap-2 text-xl font-bold"
          >
            <Spinner />
            煮込み中…
          </p>
          <p className="mt-2 text-center text-sm text-ink/70">
            引かれた札を、1つの案に煮込んでいます。
          </p>
        </>
      )}
    </>
  );
}
