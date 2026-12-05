const jsonError = (status, code, message) =>
  new Response(JSON.stringify({ success: false, error: { code, message } }), {
    status,
    headers: { "content-type": "application/json" },
  });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      if (!env.API_ORIGIN) {
        return jsonError(500, "CONFIG", "API_ORIGIN is not configured for this Worker.");
      }

      const headers = new Headers(request.headers);
      headers.delete("host");
      headers.delete("x-client-ip");
      headers.delete("x-proxy-secret");
      headers.set("x-client-ip", request.headers.get("cf-connecting-ip") ?? "unknown");
      if (env.PROXY_SECRET) headers.set("x-proxy-secret", env.PROXY_SECRET);

      return fetch(new URL(url.pathname + url.search, env.API_ORIGIN), {
        method: request.method,
        headers,
        body: request.method === "GET" || request.method === "HEAD" ? null : request.body,
        redirect: "manual",
      });
    }

    return env.ASSETS.fetch(request);
  },
};
