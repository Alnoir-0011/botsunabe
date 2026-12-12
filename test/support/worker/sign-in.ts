import { exports } from "cloudflare:workers";
import { network } from "@test/worker/network.ts";
import { HttpResponse, http } from "msw";

export const origin = "http://example.com";

export type Provider = "github" | "google";

export type ProviderUser = {
  id: string;
  name: string | null;
  email: string;
  verified: boolean;
};

const defaultUser: ProviderUser = {
  id: "100",
  name: "Taro",
  email: "taro@example.com",
  verified: true,
};

const base64Url = (value: object) =>
  btoa(JSON.stringify(value)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

function stubProvider(provider: Provider, user: ProviderUser) {
  if (provider === "github") {
    network.use(
      http.post("https://github.com/login/oauth/access_token", () =>
        HttpResponse.json({ access_token: "github-access-token", token_type: "bearer" }),
      ),
      http.get("https://api.github.com/user", () =>
        HttpResponse.json({
          id: Number(user.id),
          login: "taro-login",
          name: user.name,
          email: null,
        }),
      ),
      http.get("https://api.github.com/user/emails", () =>
        HttpResponse.json([{ email: user.email, primary: true, verified: user.verified }]),
      ),
    );
    return;
  }
  const idToken = [
    base64Url({ alg: "RS256", kid: "test" }),
    base64Url({
      sub: user.id,
      name: user.name,
      email: user.email,
      email_verified: user.verified,
    }),
    "signature",
  ].join(".");
  network.use(
    http.post("https://oauth2.googleapis.com/token", () =>
      HttpResponse.json({
        access_token: "google-access-token",
        id_token: idToken,
        token_type: "Bearer",
      }),
    ),
  );
}

const cookiePairs = (response: Response) =>
  response.headers.getSetCookie().map((cookie) => cookie.split(";")[0] ?? "");

export function postJson(path: string, body: object, headers: Record<string, string> = {}) {
  return exports.default.fetch(`${origin}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin, ...headers },
    body: JSON.stringify(body),
    redirect: "manual",
  });
}

export async function startSignIn(provider: Provider, options: object = {}) {
  const response = await postJson("/api/auth/sign-in/social", {
    provider,
    callbackURL: "/",
    ...options,
  });
  const { url } = await response.json<{ url: string }>();
  return {
    url: new URL(url),
    state: new URL(url).searchParams.get("state") ?? "",
    cookie: cookiePairs(response).join("; "),
  };
}

export function callback(
  provider: Provider,
  state: string,
  cookie: string,
  headers: Record<string, string> = {},
) {
  return exports.default.fetch(
    `${origin}/api/auth/callback/${provider}?code=test-code&state=${state}`,
    { headers: { Cookie: cookie, ...headers }, redirect: "manual" },
  );
}

export async function signIn(
  provider: Provider,
  user: Partial<ProviderUser> = {},
  headers: Record<string, string> = {},
  options: object = {},
) {
  stubProvider(provider, { ...defaultUser, ...user });
  const started = await startSignIn(provider, options);
  const response = await callback(provider, started.state, started.cookie, headers);
  const cookie = cookiePairs(response).find((pair) => pair.includes("session_token=")) ?? "";
  return { response, cookie };
}

export async function getSession(cookie: string) {
  const response = await exports.default.fetch(`${origin}/api/auth/get-session`, {
    headers: { Cookie: cookie },
  });
  return response.json<{ user: { id: string; name: string } } | null>();
}
