import { useEffect, useState } from "react";
import { authClient } from "../lib/authClient.ts";
import { Spinner } from "./Spinner.tsx";

const providers = [
  { id: "github", name: "GitHub" },
  { id: "google", name: "Google" },
] as const;

type ProviderId = (typeof providers)[number]["id"];

type Props = {
  returnTo: string;
  errorCode?: string;
};

function toMessage(errorCode: string) {
  if (errorCode === "account_not_linked") {
    return "このメールアドレスは、別の方法で登録されています。前回と同じ方法でログインしてください。";
  }
  return "ログインできませんでした。もう一度お試しください。";
}

export function LoginButtons({ returnTo, errorCode }: Props) {
  const [startError, setStartError] = useState<string>();
  const [movingTo, setMovingTo] = useState<ProviderId>();
  const shownError = startError ?? errorCode;

  // 移動中のままにしないのは、ブラウザの「戻る」で画面が復元されると、ボタンが押せないまま残るため
  useEffect(() => {
    function reset(event: PageTransitionEvent) {
      if (event.persisted) {
        setMovingTo(undefined);
      }
    }
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  async function logIn(provider: ProviderId) {
    setStartError(undefined);
    setMovingTo(provider);
    // 戻り値の error だけを見ないのは、通信できないと例外になり、ボタンが押せないまま残るため
    const started = await authClient.signIn
      .social({ provider, callbackURL: returnTo, errorCallbackURL: returnTo })
      .then(
        ({ error }) => !error,
        () => false,
      );
    if (!started) {
      setStartError("start_failed");
      setMovingTo(undefined);
    }
  }

  return (
    <div className="mt-4 space-y-3">
      {shownError !== undefined && <p role="alert">{toMessage(shownError)}</p>}
      {providers.map((provider) => (
        <button
          key={provider.id}
          type="button"
          className="flex w-full items-center justify-center gap-2 rounded-lg border-2 border-ink px-4 py-3 font-bold disabled:opacity-60"
          disabled={movingTo !== undefined}
          onClick={() => logIn(provider.id)}
        >
          {movingTo === provider.id ? (
            <>
              <Spinner />
              {provider.name} でログイン中
            </>
          ) : (
            `${provider.name} でログイン`
          )}
        </button>
      ))}
    </div>
  );
}
