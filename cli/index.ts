import { mkdir } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
// @ts-ignore - runtime dependency installed via bun install
import puppeteer from "puppeteer";
// @ts-ignore - type resolution for pngjs in Bun can be inconsistent
import { PNG } from "pngjs";
import { startServer } from "./server";

const OUTPUT_DIR = join(import.meta.dir, "output");
const SERVER_PORT = 3000;
const REPO_ROOT = resolve(import.meta.dir, "..");

function printUsage() {
	console.log("Usage: bun run index.ts <tileset-directory-or-tileset.json> [output-file]");
	console.log("Example: bun run index.ts ../input/20260318_terra_b3dms");
	console.log("Example: bun run index.ts ../input/20260318_terra_b3dms/tileset.json terrain.png");
}

function normalizeTilesetPath(inputPath: string): string {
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

function toOutputFilename(tilesetPath: string, outputArg?: string): string {
	if (outputArg && outputArg.trim().length > 0) {
		return outputArg.toLowerCase().endsWith(".png") ? outputArg : `${outputArg}.png`;
	}

	const base = tilesetPath
		.replace(/^\/+/, "")
		.replace(/\/tileset\.json$/i, "")
		.replace(/[^a-zA-Z0-9_-]+/g, "_")
		.replace(/^_+|_+$/g, "");
	return `${base || "render"}.png`;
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

async function main() {
	const args = process.argv.slice(2);
	if (args.length === 0) {
		printUsage();
		process.exit(1);
	}

	const inputArg = args[0]!;
	const tilesetPath = normalizeTilesetPath(inputArg);
	const outputFile = toOutputFilename(tilesetPath, args[1]);
	const outputPath = join(OUTPUT_DIR, outputFile);

	console.log(`🧭 Tileset: ${tilesetPath}`);
	console.log(`🖼️ Output: ${outputPath}`);

	await mkdir(OUTPUT_DIR, { recursive: true });

	const server = startServer();
	let browser: Awaited<ReturnType<typeof puppeteer.launch>> | undefined;

	try {
		browser = await puppeteer.launch({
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

		const page = await browser.newPage();
		page.on("console", (msg: { text: () => string }) => {
			const text = msg.text();
			console.log(`[viewer] ${text}`);
		});
		page.on("pageerror", (err: unknown) => {
			const message = err instanceof Error ? err.message : String(err);
			console.log(`[viewer-pageerror] ${message}`);
		});

		const viewerUrl = new URL(`http://localhost:${SERVER_PORT}/index.html`);
		viewerUrl.searchParams.set("tileset", tilesetPath);

		await page.goto(viewerUrl.toString(), {
			waitUntil: "domcontentloaded",
			timeout: 120000,
		});

		await page.waitForFunction(
			() => (window as any).__cliReady === true && typeof (window as any).runCliRender === "function",
			{ timeout: 120000 },
		);

		const result = await page.evaluate(async (tilesetForRender) => {
			const renderFn = (window as any).runCliRender;
			if (typeof renderFn !== "function") {
				throw new Error("runCliRender is not available on window");
			}

			const exportResult = await renderFn({
				tileset: tilesetForRender,
				width: 4096,
				height: 4096,
				padding: 1.15,
				maxSSE: 0.5,
			});

			return exportResult;
		}, tilesetPath);

		if (!result?.width || !result?.height) {
			throw new Error("Renderer did not return output dimensions");
		}

		await page.setViewport({
			width: result.width,
			height: result.height,
			deviceScaleFactor: 1,
		});

		const canvasHandle = await page.$("#cliContainer canvas");
		if (!canvasHandle) {
			throw new Error("Cannot find Cesium canvas for screenshot capture");
		}

		const rawBytes = (await canvasHandle.screenshot({ type: "png" })) as Uint8Array;
		const rawBuffer = Buffer.from(rawBytes);
		const cropped = cropPngBackground(rawBuffer);
		await Bun.write(outputPath, cropped.buffer);

		console.log(`✅ Saved image: ${outputPath}`);
		if (cropped.cropped) {
			console.log(`📐 Final size: ${cropped.width}x${cropped.height} (cropped from ${result.width}x${result.height})`);
		} else {
			console.log(`📐 Final size: ${result.width}x${result.height}`);
		}
	} finally {
		await browser?.close();
		server.stop(true);
	}
}

main().catch((error) => {
	console.error("❌ CLI export failed:", error instanceof Error ? error.message : error);
	process.exit(1);
});
