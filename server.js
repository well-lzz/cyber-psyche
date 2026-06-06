import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import handler from "./api/analyze.js";

const root = fileURLToPath(new URL("./public/", import.meta.url));
const port = Number(process.env.PORT || 8787);
const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host}`);

  if (url.pathname === "/api/analyze") {
    const query = Object.fromEntries(url.searchParams.entries());
    await handler(
      { query },
      {
        setHeader: (...args) => response.setHeader(...args),
        status(code) {
          response.statusCode = code;
          return this;
        },
        json(payload) {
          response.setHeader("Content-Type", "application/json; charset=utf-8");
          response.end(JSON.stringify(payload));
        },
      },
    );
    return;
  }

  const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
  const safePath = normalize(pathname).replace(/^(\.\.[/\\])+/, "");
  const filePath = join(root, safePath);

  if (!filePath.startsWith(root)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  try {
    const content = await readFile(filePath);
    response.setHeader("Content-Type", mimeTypes[extname(filePath)] || "application/octet-stream");
    response.end(content);
  } catch {
    response.writeHead(404);
    response.end("Not found");
  }
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${port} is already in use. The preview server may already be running.`);
    console.error(`Open http://localhost:${port}, or start another one with: $env:PORT=8788; node server.js`);
    process.exit(1);
  }

  throw error;
});

server.listen(port, () => {
  const tokenStatus = process.env.GITHUB_TOKEN ? "GITHUB_TOKEN 已启用" : "未设置 GITHUB_TOKEN，仍可能被 GitHub 限流";
  console.log(`Cyber psyche dashboard: http://localhost:${port}`);
  console.log(tokenStatus);
});
