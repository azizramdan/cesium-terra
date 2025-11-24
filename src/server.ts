import { join } from "path";

const PORT = 3000;
const PUBLIC_DIR = join(import.meta.dir, "..");

// MIME type mapping for proper content serving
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

export function startServer() {
  const server = Bun.serve({
    port: PORT,
    async fetch(req) {
      const url = new URL(req.url);
      let pathname = url.pathname;

      // Default to index.html for root path
      if (pathname === "/") {
        pathname = "/index.html";
      }

      try {
        // Build the file path
        let filePath = join(PUBLIC_DIR, pathname);
        
        // Try to serve the file
        const file = Bun.file(filePath);
        const exists = await file.exists();

        if (!exists) {
          return new Response("404 Not Found", { 
            status: 404,
            headers: {
              "Access-Control-Allow-Origin": "*",
            }
          });
        }

        const mimeType = getMimeType(filePath);
        
        return new Response(file, {
          headers: {
            "Content-Type": mimeType,
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type",
          },
        });
      } catch (error) {
        console.error("Error serving file:", error);
        return new Response("Internal Server Error", { 
          status: 500,
          headers: {
            "Access-Control-Allow-Origin": "*",
          }
        });
      }
    },
  });

  console.log(`🌍 Cesium 3D Tiles Viewer running at http://localhost:${PORT}`);
  console.log(`📂 Serving files from: ${PUBLIC_DIR}`);
  
  return server;
}
