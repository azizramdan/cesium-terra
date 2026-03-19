import { mkdir } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
// @ts-ignore - runtime dependency installed via bun install
import puppeteer from "puppeteer";
// @ts-ignore - type resolution for pngjs in Bun can be inconsistent
import { PNG } from "pngjs";
import { startServer } from "./server";

const REPO_ROOT = resolve(import.meta.dir, "..");
const DEFAULT_OUTPUT_DIR = join(import.meta.dir, "output");
const DEFAULT_SERVER_PORT = 3000;

export type RenderOptions = {
  /**
   * Target render width before cropping.
   * Higher values increase detail and render time.
   */
  width?: number;
  /**
   * Fallback render height.
   * Final render height can be adjusted by tileset aspect ratio.
   */
  height?: number;
  /**
   * Framing scale for map bounds.
   * 1.0 is tight, >1.0 adds extra space around the map.
   */
  padding?: number;
  /**
   * Cesium maximum screen-space error.
   * Lower values produce higher detail but slower renders.
   */
  maxSSE?: number;
  /**
   * If true, crop uniform background from output image.
   */
  cropBackground?: boolean;
  /**
   * Margin ratio added back after cropping (0.08 = ~8% per side).
   */
  cropMarginRatio?: number;
  /**
   * Background RGB used by crop detection.
   */
  backgroundColor?: [number, number, number];
  /**
   * Allowed color difference for background detection during crop.
   */
  backgroundTolerance?: number;
};

export type ThumbnailResult = {
  ok: boolean;
  outputPath: string;
  width: number;
  height: number;
  renderWidth: number;
  renderHeight: number;
  cropped: boolean;
  durationMs: number;
};

export type ThumbnailRendererConfig = {
  outputDir?: string;
  serverPort?: number;
  logViewerConsole?: boolean;
};

function sanitizeBaseName(name: string): string {
  return name
    .replace(/^\/+/, "")
    .replace(/\/tileset\.json$/i, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function defaultOutputFilename(inputPath: string): string {
  const normalized = inputPath.replace(/\\/g, "/");
  const withTileset = normalized.endsWith("tileset.json")
    ? normalized
    : `${normalized}/tileset.json`;
  const base = sanitizeBaseName(withTileset);
  return `${base || "render"}.png`;
}

export function normalizeTilesetPath(inputPath: string): string {
  const normalizedInput = inputPath.replace(/\\/g, "/");
  const withTileset = normalizedInput.endsWith("tileset.json")
    ? normalizedInput
    : `${normalizedInput}/tileset.json`;

  const looksCwdRelative =
    withTileset.startsWith("./") ||
    withTileset.startsWith("../") ||
    withTileset.startsWith("/");

  const absolutePath = looksCwdRelative
    ? resolve(process.cwd(), withTileset)
    : resolve(REPO_ROOT, withTileset);

  const repoRelative = relative(REPO_ROOT, absolutePath).replace(/\\/g, "/");
  if (repoRelative.startsWith("..") || repoRelative.length === 0) {
    throw new Error(`Tileset path must be inside repository: ${inputPath}`);
  }

  return `/${repoRelative}`;
}

function cropPngBackground(
  pngBuffer: Buffer,
  background: [number, number, number] = [26, 26, 26],
  tolerance = 3,
  marginRatio = 0.08,
): { buffer: Buffer; width: number; height: number; cropped: boolean } {
  const png = PNG.sync.read(pngBuffer);
  const { width, height, data } = png;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (width * y + x) * 4;
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      const a = data[i + 3]!;

      const isBackground =
        Math.abs(r - background[0]) <= tolerance &&
        Math.abs(g - background[1]) <= tolerance &&
        Math.abs(b - background[2]) <= tolerance &&
        a === 255;

      if (!isBackground) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < 0 || maxY < 0) {
    return { buffer: pngBuffer, width, height, cropped: false };
  }

  const baseWidth = maxX - minX + 1;
  const baseHeight = maxY - minY + 1;

  const marginX = Math.max(8, Math.round(baseWidth * marginRatio));
  const marginY = Math.max(8, Math.round(baseHeight * marginRatio));

  minX = Math.max(0, minX - marginX);
  minY = Math.max(0, minY - marginY);
  maxX = Math.min(width - 1, maxX + marginX);
  maxY = Math.min(height - 1, maxY + marginY);

  const cropWidth = maxX - minX + 1;
  const cropHeight = maxY - minY + 1;
  if (cropWidth === width && cropHeight === height) {
    return { buffer: pngBuffer, width, height, cropped: false };
  }

  const out = new PNG({ width: cropWidth, height: cropHeight });
  PNG.bitblt(png, out, minX, minY, cropWidth, cropHeight, 0, 0);
  return {
    buffer: PNG.sync.write(out),
    width: cropWidth,
    height: cropHeight,
    cropped: true,
  };
}

export class ThumbnailRenderer {
  private outputDir: string;
  private serverPort: number;
  private logViewerConsole: boolean;
  private server?: ReturnType<typeof startServer>;
  private browser?: Awaited<ReturnType<typeof puppeteer.launch>>;
  private page?: Awaited<ReturnType<Awaited<ReturnType<typeof puppeteer.launch>>["newPage"]>>;
  private initialized = false;
  private queue: Promise<void> = Promise.resolve();

  constructor(config: ThumbnailRendererConfig = {}) {
    this.outputDir = config.outputDir || DEFAULT_OUTPUT_DIR;
    this.serverPort = config.serverPort || DEFAULT_SERVER_PORT;
    this.logViewerConsole = config.logViewerConsole !== false;
  }

  private async runExclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  async init(): Promise<void> {
    if (this.initialized) {
      return;
    }

    this.server = startServer();
    this.browser = await puppeteer.launch({
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--enable-webgl",
        "--ignore-gpu-blocklist",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
      ],
      defaultViewport: {
        width: 1600,
        height: 900,
        deviceScaleFactor: 1,
      },
    });

    this.page = await this.browser.newPage();
    if (this.logViewerConsole) {
      this.page.on("console", (msg: { text: () => string }) => {
        console.log(`[viewer] ${msg.text()}`);
      });
      this.page.on("pageerror", (err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        console.log(`[viewer-pageerror] ${message}`);
      });
    }

    const viewerUrl = new URL(`http://localhost:${this.serverPort}/index.html`);
    await this.page.goto(viewerUrl.toString(), {
      waitUntil: "domcontentloaded",
      timeout: 120000,
    });

    await this.page.waitForFunction(
      () => (window as any).__cliReady === true && typeof (window as any).runCliRender === "function",
      { timeout: 120000 },
    );

    await mkdir(this.outputDir, { recursive: true });
    this.initialized = true;
  }

  async getThumbnailMap(
    inputPath: string,
    outputPath?: string,
    options: RenderOptions = {},
  ): Promise<ThumbnailResult> {
    return this.runExclusive(async () => {
      const startedAt = Date.now();
      if (!this.initialized) {
        await this.init();
      }
      if (!this.page) {
        throw new Error("Renderer page not initialized");
      }

      const tilesetPath = normalizeTilesetPath(inputPath);
      const finalOutputPath = outputPath
        ? isAbsolute(outputPath)
          ? outputPath
          : resolve(process.cwd(), outputPath)
        : join(this.outputDir, defaultOutputFilename(inputPath));

      await mkdir(dirname(finalOutputPath), { recursive: true });

      const renderWidth = options.width ?? 4096;
      const renderHeight = options.height ?? 4096;
      const renderPadding = options.padding ?? 1.15;
      const renderMaxSSE = options.maxSSE ?? 0.5;

      const result = await this.page.evaluate(
        async ({ tilesetForRender, width, height, padding, maxSSE }) => {
          const renderFn = (window as any).runCliRender;
          if (typeof renderFn !== "function") {
            throw new Error("runCliRender is not available on window");
          }

          return renderFn({
            tileset: tilesetForRender,
            width,
            height,
            padding,
            maxSSE,
          });
        },
        {
          tilesetForRender: tilesetPath,
          width: renderWidth,
          height: renderHeight,
          padding: renderPadding,
          maxSSE: renderMaxSSE,
        },
      );

      if (!result?.width || !result?.height) {
        throw new Error("Renderer did not return output dimensions");
      }

      await this.page.setViewport({
        width: result.width,
        height: result.height,
        deviceScaleFactor: 1,
      });

      const canvasHandle = await this.page.$("#cliContainer canvas");
      if (!canvasHandle) {
        throw new Error("Cannot find Cesium canvas for screenshot capture");
      }

      const rawBytes = (await canvasHandle.screenshot({ type: "png" })) as Uint8Array;
      const rawBuffer = Buffer.from(rawBytes);

      const cropBackground = options.cropBackground !== false;
      const cropMarginRatio = options.cropMarginRatio ?? 0.08;
      const backgroundColor = options.backgroundColor ?? [26, 26, 26];
      const backgroundTolerance = options.backgroundTolerance ?? 3;

      const processed = cropBackground
        ? cropPngBackground(rawBuffer, backgroundColor, backgroundTolerance, cropMarginRatio)
        : { buffer: rawBuffer, width: result.width, height: result.height, cropped: false };

      await Bun.write(finalOutputPath, processed.buffer);

      return {
        ok: true,
        outputPath: finalOutputPath,
        width: processed.width,
        height: processed.height,
        renderWidth: result.width,
        renderHeight: result.height,
        cropped: processed.cropped,
        durationMs: Date.now() - startedAt,
      };
    });
  }

  async close(): Promise<void> {
    await this.queue;
    await this.page?.close();
    await this.browser?.close();
    this.server?.stop(true);

    this.page = undefined;
    this.browser = undefined;
    this.server = undefined;
    this.initialized = false;
  }
}
