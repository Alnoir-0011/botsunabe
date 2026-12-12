import { useEffect, useState } from "react";
import { authClient } from "../lib/authClient.ts";
import { Spinner } from "./Spinner.tsx";

const providers = [
  { id: "github", name: "GitHub", logo: "/github-mark.svg" },
  { id: "google", name: "Google", logo: "/google-g.png" },
] as const;

// テーマの色やフォントを使わないのは、Google の規約で見た目が決まっていて、
// GitHub のボタンも Google より目立たせられないため。
// 押せない間にボタン全体を薄くしないのは、ロゴの色が変わるため
const buttonClass =
  "flex h-10 w-full items-center justify-center gap-2.5 rounded border border-[#747775] bg-white px-3 font-login text-sm font-medium text-[#1f1f1f] disabled:text-[#1f1f1f]/50";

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
      .social({
        provider,
        callbackURL: returnTo,
        errorCallbackURL: returnTo,
        newUserCallbackURL: "/settings?welcome=true",
      })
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
          className={buttonClass}
          disabled={movingTo !== undefined}
          onClick={() => logIn(provider.id)}
        >
          {/* object-contain にするのは、正方形でないロゴを引き伸ばさないため */}
          <img src={provider.logo} alt="" className="size-5 shrink-0 object-contain" />
          {movingTo === provider.id ? (
            <>
              {provider.name} でログイン中
              <Spinner />
            </>
          ) : (
            `${provider.name} でログイン`
          )}
        </button>
      ))}
    </div>
  );
}
