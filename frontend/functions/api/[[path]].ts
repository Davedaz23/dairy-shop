// Cloudflare Pages Function: serves /api/* from the Render backend, so the
// admin cookie is first-party. Counts against the free Workers request quota.
interface Env {
  API_ORIGIN: string;
  PROXY_SECRET: string;
}

export const onRequest = async ({ request, env }: { request: Request; env: Env }) => {
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.set("x-client-ip", request.headers.get("cf-connecting-ip") ?? "unknown");
  headers.set("x-proxy-secret", env.PROXY_SECRET);
  return fetch(new URL(url.pathname + url.search, env.API_ORIGIN), {
    method: request.method, headers, body: request.body, redirect: "manual",
  });
};
