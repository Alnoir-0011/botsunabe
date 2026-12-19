import { useEffect, useState } from "react";
import { authClient } from "../lib/authClient.ts";
import { toLoginErrorMessage } from "../lib/loginErrorMessage.ts";
import { useToast } from "../lib/toast.ts";
import { LegalConsentNote } from "./LegalConsentNote.tsx";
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

// URL や URLSearchParams で組み立て直さないのは、既存の検索パラメーターが再エンコードされ、戻り先が変わるため
function withLoginSuccess(path: string) {
  const fragmentStart = path.indexOf("#");
  const body = fragmentStart === -1 ? path : path.slice(0, fragmentStart);
  const fragment = fragmentStart === -1 ? "" : path.slice(fragmentStart);
  return `${body}${body.includes("?") ? "&" : "?"}login=success${fragment}`;
}

function toWelcomePath(returnTo: string) {
  return returnTo === "/"
    ? "/settings?welcome=true"
    : `/settings?welcome=true&returnTo=${encodeURIComponent(returnTo)}`;
}

function toLoginErrorPath(returnTo: string) {
  return returnTo === "/" ? "/login" : `/login?returnTo=${encodeURIComponent(returnTo)}`;
}

type Props = {
  returnTo: string;
  // 設定画面を経由させないのは、ゲストの引き継ぎ（S-08）で、設定画面に止まった人が、札を引き継がないまま離れるため
  skipWelcome?: boolean;
};

export function LoginButtons({ returnTo, skipWelcome = false }: Props) {
  const toast = useToast();
  const [movingTo, setMovingTo] = useState<ProviderId>();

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
    setMovingTo(provider);
    // 戻り値の error だけを見ないのは、通信できないと例外になり、ボタンが押せないまま残るため
    const started = await authClient.signIn
      .social({
        provider,
        callbackURL: withLoginSuccess(returnTo),
        errorCallbackURL: toLoginErrorPath(returnTo),
        newUserCallbackURL: withLoginSuccess(skipWelcome ? returnTo : toWelcomePath(returnTo)),
      })
      .then(
        ({ error }) => !error,
        () => false,
      );
    if (!started) {
      toast.error(toLoginErrorMessage());
      setMovingTo(undefined);
    }
  }

  return (
    <div className="mt-4 space-y-3">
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
      <LegalConsentNote />
    </div>
  );
}
