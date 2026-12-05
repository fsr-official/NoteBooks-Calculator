import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { compileDesmos2D } from "./src/lib/desmos-2d.ts";
import { compileDesmos3D } from "./src/lib/desmos-3d.ts";

const root = fileURLToPath(new URL(".", import.meta.url));
const host = "127.0.0.1";
const port = 4173;
const MAX_BODY_BYTES = 256 * 1024;
const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

if (existsSync(`${root}/.env.local`)) {
  process.loadEnvFile(`${root}/.env.local`);
}

function sendJson(response, status, value) {
  response.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(value));
}

function rejectNonLocalRequest(request, response) {
  const requestHost = request.headers.host?.split(":")[0];
  if (requestHost !== host && requestHost !== "localhost") {
    sendJson(response, 403, { error: "This sandbox only accepts localhost requests." });
    return true;
  }
  const origin = request.headers.origin;
  if (origin && new URL(origin).host !== request.headers.host) {
    sendJson(response, 403, { error: "Cross-origin requests are not allowed." });
    return true;
  }
  return false;
}

async function readJsonBody(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > MAX_BODY_BYTES) {
      const error = new Error("Request body is too large.");
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Request body must be valid JSON.");
    error.statusCode = 400;
    throw error;
  }
}

async function proxyDesmosScript(response) {
  const apiKey = process.env.DESMOS_API_KEY?.trim();
  if (!apiKey) {
    sendJson(response, 503, { error: "DESMOS_API_KEY is missing from desmos/.env.local." });
    return;
  }
  try {
    const upstream = await fetch(
      `https://www.desmos.com/api/v1.11/calculator.js?apiKey=${encodeURIComponent(apiKey)}`,
      {
        headers: { Accept: "application/javascript, text/javascript, */*;q=0.8" },
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!upstream.ok) {
      console.error(`Desmos API request failed with HTTP ${upstream.status}.`);
      sendJson(response, 502, { error: `Desmos returned HTTP ${upstream.status}.` });
      return;
    }
    response.writeHead(200, {
      "Cache-Control": "no-store",
      "Content-Type": "application/javascript; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    });
    response.end(await upstream.text());
  } catch (error) {
    console.error("Could not fetch the Desmos API script.", error instanceof Error ? error.message : error);
    sendJson(response, 502, { error: "Could not reach Desmos. Check the server output and network." });
  }
}

async function handleRequest(request, response) {
  if (rejectNonLocalRequest(request, response)) return;
  const url = new URL(request.url ?? "/", `http://${host}:${port}`);

  if (url.pathname === "/api/status") {
    if (request.method !== "GET") {
      sendJson(response, 405, { error: "Use GET to check local sandbox status." });
      return;
    }
    sendJson(response, 200, { apiKeyConfigured: Boolean(process.env.DESMOS_API_KEY?.trim()) });
    return;
  }

  if (url.pathname === "/api/compile") {
    if (request.method !== "POST") {
      sendJson(response, 405, { error: "Use POST to compile DSL source." });
      return;
    }
    try {
      const body = await readJsonBody(request);
      if (
        typeof body !== "object"
        || body === null
        || typeof body.source !== "string"
        || (body.mode !== "2d" && body.mode !== "3d")
      ) {
        sendJson(response, 400, { error: "Provide a source string and mode '2d' or '3d'." });
        return;
      }
      const result = body.mode === "2d"
        ? compileDesmos2D(body.source)
        : compileDesmos3D(body.source);
      sendJson(response, 200, result);
    } catch (error) {
      sendJson(response, error.statusCode ?? 500, {
        error: error instanceof Error ? error.message : "Could not compile this source.",
      });
    }
    return;
  }

  if (url.pathname === "/api/desmos.js" || url.pathname === "/api/desmos3d.js") {
    if (request.method !== "GET") {
      sendJson(response, 405, { error: "Use GET to load the Desmos API." });
      return;
    }
    await proxyDesmosScript(response);
    return;
  }

  const files = new Map([
    ["/", "index.html"],
    ["/main.js", "main.js"],
    ["/src/lib/state-audit.js", "src/lib/state-audit.js"],
    ["/style.css", "src/style.css"],
  ]);
  const relativePath = files.get(url.pathname);
  if (!relativePath || request.method !== "GET") {
    sendJson(response, 404, { error: "Not found." });
    return;
  }
  try {
    const content = await readFile(new URL(relativePath, `file://${root}/`));
    response.writeHead(200, {
      "Cache-Control": "no-store",
      "Content-Type": MIME_TYPES[relativePath.endsWith(".css") ? ".css" : relativePath.endsWith(".html") ? ".html" : ".js"],
      "X-Content-Type-Options": "nosniff",
    });
    response.end(content);
  } catch (error) {
    console.error("Could not serve a sandbox asset.", error instanceof Error ? error.message : error);
    sendJson(response, 500, { error: "Could not load a sandbox asset." });
  }
}

createServer((request, response) => {
  void handleRequest(request, response).catch((error) => {
    console.error("Sandbox request failed.", error instanceof Error ? error.message : error);
    if (!response.headersSent) sendJson(response, 500, { error: "The local sandbox encountered an error." });
    else response.destroy();
  });
}).listen(port, host, () => {
  console.log(`Desmos DSL sandbox: http://${host}:${port}`);
});
