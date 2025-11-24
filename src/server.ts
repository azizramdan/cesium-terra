import { join } from "path";
import crypto from "crypto";

const PORT = 3000;
const PUBLIC_DIR = join(import.meta.dir, "..");

// Dummy token store (in real S3, this would be pre-signed URL validation)
const validTokens = new Map<string, { path: string; expires: number }>();

// Generate dummy token (simulates S3 pre-signed URL)
function generateToken(path: string): string {
  const token = crypto.randomBytes(16).toString('hex');
  const expires = Date.now() + 3600000; // 1 hour expiry
  validTokens.set(token, { path, expires });
  return token;
}

// Validate token (simulates S3 signature validation)
function validateToken(token: string, path: string): boolean {
  const tokenData = validTokens.get(token);
  if (!tokenData) {
    console.log(`⚠️  Token not found: ${token}`);
    return false;
  }
  if (tokenData.expires < Date.now()) {
    console.log(`⚠️  Token expired for: ${path}`);
    validTokens.delete(token);
    return false;
  }
  // Normalize both paths - ensure both have leading slash
  const normalizedStoredPath = tokenData.path.startsWith('/') ? tokenData.path : '/' + tokenData.path;
  const normalizedRequestPath = path.startsWith('/') ? path : '/' + path;
  
  const isValid = normalizedStoredPath === normalizedRequestPath;
  if (!isValid) {
    console.log(`⚠️  Path mismatch - Token: ${normalizedStoredPath}, Request: ${normalizedRequestPath}`);
  }
  return isValid;
}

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

      // Handle /assets endpoint (simulates S3 signed URL generation)
      if (pathname === "/assets") {
        const requestedPath = url.searchParams.get("path");
        if (!requestedPath) {
          return new Response(JSON.stringify({ error: "Missing path parameter" }), {
            status: 400,
            headers: {
              "Content-Type": "application/json",
              "Access-Control-Allow-Origin": "*",
            },
          });
        }

        // Normalize path - ensure it starts with /
        const normalizedPath = requestedPath.startsWith('/') ? requestedPath : '/' + requestedPath;
        
        // Generate signed URL (with dummy token)
        const token = generateToken(normalizedPath);
        const signedUrl = `http://localhost:${PORT}${normalizedPath}?token=${token}`;
        
        console.log(`🔑 Generated signed URL for: ${normalizedPath}`);
        
        return new Response(JSON.stringify({ url: signedUrl }), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
          },
        });
      }

      // Default to index.html for root path
      if (pathname === "/") {
        pathname = "/index.html";
      }

      try {
        // Check for token in query params (simulates S3 signed URL validation)
        const token = url.searchParams.get("token");
        const requiresToken = pathname.includes('.json') || pathname.includes('.b3dm');
        
        if (token) {
          if (!validateToken(token, pathname)) {
            console.log(`❌ Invalid or expired token for: ${pathname}`);
            console.log(`   Token: ${token}, Path: ${pathname}`);
            return new Response("403 Forbidden - Invalid or expired token", {
              status: 403,
              headers: {
                "Access-Control-Allow-Origin": "*",
              },
            });
          }
          console.log(`✅ Valid token for: ${pathname}`);
        } else if (requiresToken && !pathname.includes('node_modules')) {
          // Tiles and tilesets require token (except node_modules files)
          console.log(`❌ Missing token for: ${pathname}`);
          return new Response("403 Forbidden - Token required", {
            status: 403,
            headers: {
              "Access-Control-Allow-Origin": "*",
            },
          });
        }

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
        
        if (token) {
          console.log(`📦 Serving ${pathname} with valid token`);
        }
        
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
