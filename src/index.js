const ALLOWED_PREFIXES = [
  "weather/v1/",
  "airquality/v1/",
  "weatheralert/v1/",
  "geo/v2/city/lookup",
];

function getCacheTtl(relPath) {
  if (relPath.startsWith("weatheralert/v1/")) return 180;
  if (relPath.startsWith("weather/v1/current/")) return 300;
  if (relPath.startsWith("airquality/v1/")) return 600;
  if (relPath.startsWith("weather/v1/hourly/")) return 900;
  if (relPath.startsWith("weather/v1/daily/")) return 1800;
  if (relPath.startsWith("geo/v2/")) return 86400;
  return 180;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // 非 /api/ 请求全部交给静态资源 (public/index.html)
    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    if (request.method !== "GET") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    const relPath = url.pathname.replace(/^\/api\/+/, "");

    if (relPath === "health") {
      return new Response(
        JSON.stringify({
          ok: true,
          mode: "proxy",
          configured: Boolean(env.QWEATHER_API_HOST && env.QWEATHER_API_KEY),
        }),
        {
          status: 200,
          headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
        }
      );
    }

    if (!ALLOWED_PREFIXES.some((p) => relPath.startsWith(p))) {
      return new Response(
        JSON.stringify({ error: { status: 403, title: "Forbidden", detail: "不允许代理该接口路径" } }),
        { status: 403, headers: { "content-type": "application/json; charset=utf-8" } }
      );
    }

    const host = String(env.QWEATHER_API_HOST || "").trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    const apiKey = String(env.QWEATHER_API_KEY || "").trim();
    if (!host || !apiKey) {
      return new Response(
        JSON.stringify({ error: { status: 500, title: "Misconfigured", detail: "请在 Cloudflare 配置 QWEATHER_API_HOST 和 QWEATHER_API_KEY" } }),
        { status: 500, headers: { "content-type": "application/json; charset=utf-8" } }
      );
    }

    const ttl = getCacheTtl(relPath);
    const upstreamResp = await fetch(`https://${host}/${relPath}${url.search}`, {
      method: "GET",
      headers: { "X-QW-Api-Key": apiKey, Accept: "application/json" },
      cf: { cacheTtl: ttl, cacheEverything: true },
    });

    const body = await upstreamResp.text();
    return new Response(body, {
      status: upstreamResp.status,
      headers: {
        "content-type": upstreamResp.headers.get("content-type") || "application/json; charset=utf-8",
        "cache-control": `public, max-age=${ttl}`,
      },
    });
  },
};
