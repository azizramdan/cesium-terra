import { join, resolve } from "node:path";

const PORT = 3000;
const CLI_ROOT = resolve(import.meta.dir);
const REPO_ROOT = resolve(import.meta.dir, "..");

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "application/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".b3dm": "application/octet-stream",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".ttf": "font/ttf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function getMimeType(filePath: string): string {
  const ext = filePath.substring(filePath.lastIndexOf("."));
  return MIME_TYPES[ext] || "application/octet-stream";
}

function safeResolve(baseDir: string, pathname: string): string | null {
  const resolved = resolve(baseDir, pathname.replace(/^\/+/, ""));
  if (!resolved.startsWith(baseDir)) {
    return null;
  }
  return resolved;
}

async function findFile(pathname: string): Promise<string | null> {
  const cliPath = safeResolve(CLI_ROOT, pathname);
  if (cliPath) {
    const cliFile = Bun.file(cliPath);
    if (await cliFile.exists()) {
      return cliPath;
    }
  }

  const repoPath = safeResolve(REPO_ROOT, pathname);
  if (repoPath) {
    const repoFile = Bun.file(repoPath);
    if (await repoFile.exists()) {
      return repoPath;
    }
  }

  return null;
}

export function startServer() {
  const server = Bun.serve({
    port: PORT,
    async fetch(req) {
      const url = new URL(req.url);
      let pathname = url.pathname;

      if (pathname === "/favicon.ico") {
        return new Response(null, { status: 204 });
      }

      if (pathname === "/") {
        pathname = "/index.html";
      }

      const filePath = await findFile(pathname);
      if (!filePath) {
        return new Response("404 Not Found", {
          status: 404,
          headers: {
            "Access-Control-Allow-Origin": "*",
          },
        });
      }

      const file = Bun.file(filePath);
      return new Response(file, {
        headers: {
          "Content-Type": getMimeType(filePath),
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        },
      });
    },
  });

  console.log(`🌍 CLI renderer server running at http://localhost:${PORT}`);
  console.log(`📂 CLI root: ${CLI_ROOT}`);
  console.log(`📂 Repo root: ${REPO_ROOT}`);
  return server;
}
