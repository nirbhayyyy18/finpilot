import http from "node:http";
import https from "node:https";
import { URL } from "node:url";
import next from "next";

const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 32 });
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 32 });

const port = Number.parseInt(process.env.PORT || "3000", 10);
const hostname = "0.0.0.0";

function resolveBackendOrigin() {
  const explicit = (process.env.BACKEND_URL || "").trim();
  if (explicit) return explicit.replace(/\/$/, "");

  const host = (process.env.BACKEND_HOST || "").trim();
  if (host) {
    const cleanHost = host.replace(/^https?:\/\//i, "").replace(/\/$/, "");
    const proto = cleanHost.startsWith("localhost") || cleanHost.startsWith("127.0.0.1") ? "http" : "https";
    return `${proto}://${cleanHost}`;
  }

  return "http://127.0.0.1:5000";
}

const backendOrigin = resolveBackendOrigin();
const backendUrl = new URL(backendOrigin);
const app = next({ dev: false, hostname, port });
const handle = app.getRequestHandler();

function shouldProxy(urlPath = "/") {
  return urlPath === "/health" || urlPath === "/api" || urlPath.startsWith("/api/");
}

function proxyToBackend(req, res) {
  const target = new URL(req.url || "/", backendUrl);
  const transport = target.protocol === "https:" ? https : http;

  const headers = { ...req.headers };
  const originalHost = req.headers.host;
  headers.host = target.host;
  if (originalHost) headers["x-forwarded-host"] = originalHost;
  if (!headers["x-forwarded-proto"]) {
    headers["x-forwarded-proto"] = target.protocol === "https:" ? "https" : "http";
  }

  const proxyReq = transport.request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || (target.protocol === "https:" ? 443 : 80),
      method: req.method,
      path: `${target.pathname}${target.search}`,
      agent: target.protocol === "https:" ? httpsAgent : httpAgent,
      headers,
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res, { end: true });
    },
  );

  proxyReq.on("error", (err) => {
    console.error(`[web-proxy] Failed to reach backend ${backendOrigin}:`, err.message);
    if (!res.headersSent) {
      res.writeHead(502, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          success: false,
          code: "BACKEND_UNAVAILABLE",
          message: "FinPilot API is waking up or unreachable. Please retry in a few seconds.",
        }),
      );
    } else {
      res.end();
    }
  });

  req.pipe(proxyReq, { end: true });
}

await app.prepare();

const server = http.createServer((req, res) => {
  if (shouldProxy(req.url)) {
    proxyToBackend(req, res);
    return;
  }
  void handle(req, res);
});

server.listen(port, hostname, () => {
  console.log(`FinPilot Web + Proxy listening on http://${hostname}:${port} -> backend ${backendOrigin}`);
});
