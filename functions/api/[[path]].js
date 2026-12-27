// Cloudflare Pages Function: 安全代理和风天气 API，避免前端暴露 API_KEY
const ALLOWED_PREFIXES = [
  "weather/v1/",
  "airquality/v1/",
  "weatheralert/v1/",
  "geo/v2/city/lookup",
];

function getCacheTtl(relPath) {
  if (relPath.startsWith("weatheralert/v1/")) return 180; // 3 分钟
  if (relPath.startsWith("weather/v1/current/")) return 300; // 5 分钟
  if (relPath.startsWith("airquality/v1/")) return 600; // 10 分钟
  if (relPath.startsWith("weather/v1/hourly/")) return 900; // 15 分钟
  if (relPath.startsWith("weather/v1/daily/")) return 1800; // 30 分钟
  if (relPath.startsWith("geo/v2/")) return 86400; // 24 小时
  return 180;
}

export async function onRequestGet({ request, env, params }) {
  const segments = Array.isArray(params.path) ? params.path : (params.path ? [params.path] : []);
  const relPath = segments.join("/");

  // 健康检查接口：前端用于自动识别是否处于 Cloudflare 代理模式（不泄露任何密钥）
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

  // 白名单校验，防止被滥用为开放代理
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
      JSON.stringify({ error: { status: 500, title: "Misconfigured", detail: "Cloudflare 未配置 QWEATHER_API_HOST 或 QWEATHER_API_KEY 环境变量" } }),
      { status: 500, headers: { "content-type": "application/json; charset=utf-8" } }
    );
  }

  const url = new URL(request.url);
  const upstreamUrl = `https://${host}/${relPath}${url.search}`;
  const ttl = getCacheTtl(relPath);

  const upstreamResp = await fetch(upstreamUrl, {
    method: "GET",
    headers: {
      "X-QW-Api-Key": apiKey,
      "Accept": "application/json",
    },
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
}
