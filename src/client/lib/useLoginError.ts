import { useEffect, useState } from "react";

// 失敗の表示は残したまま、URL の error だけを消す。URL に残すと、再読み込みのたびに前の失敗が表示されるため
export function useLoginError(
  error: string | undefined,
  clearFromUrl: () => void,
  loggedIn: boolean,
) {
  const [loginError, setLoginError] = useState(error);
  if (loggedIn && loginError !== undefined) {
    setLoginError(undefined);
  }
  useEffect(() => {
    if (error !== undefined) {
      clearFromUrl();
    }
  }, [error, clearFromUrl]);
  return loginError;
}
