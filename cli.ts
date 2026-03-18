import { mkdir } from "node:fs/promises";
import { join } from "node:path";
// @ts-ignore - runtime dependency installed via bun install
import puppeteer from "puppeteer";
import { startServer } from "./src/server";

const OUTPUT_DIR = join(import.meta.dir, "output");
const SERVER_PORT = 3000;

function printUsage() {
	console.log("Usage: bun run cli.ts <tileset-directory-or-tileset.json> [output-file]");
	console.log("Example: bun run cli.ts input/20260318_terra_b3dms");
	console.log("Example: bun run cli.ts input/20260318_terra_b3dms/tileset.json terrain.png");
}

function normalizeTilesetPath(inputPath: string): string {
	const normalized = inputPath.replace(/^\/+/, "");
	if (normalized.endsWith("tileset.json")) {
		return `/${normalized}`;
	}
	return `/${normalized}/tileset.json`;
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

		const viewerUrl = new URL(`http://localhost:${SERVER_PORT}/cli/index.html`);
		viewerUrl.searchParams.set("tileset", tilesetPath);

		await page.goto(viewerUrl.toString(), {
			waitUntil: "domcontentloaded",
			timeout: 120000,
		});

		await page.waitForFunction(
			() => (window as any).__cliReady === true && typeof (window as any).runCliRender === "function",
			{ timeout: 120000 },
		);

		const result = await page.evaluate(async () => {
			const renderFn = (window as any).runCliRender;
			if (typeof renderFn !== "function") {
				throw new Error("runCliRender is not available on window");
			}

			const exportResult = await renderFn({
				tileset: new URL(window.location.href).searchParams.get("tileset"),
				width: 4096,
				height: 4096,
				padding: 1.15,
				maxSSE: 0.5,
			});

			return exportResult;
		});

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

		const buffer = await canvasHandle.screenshot({ type: "png" }) as Buffer;
		await Bun.write(outputPath, buffer);

		console.log(`✅ Saved image: ${outputPath}`);
		console.log(`📐 Final size: ${result.width}x${result.height}`);
	} finally {
		await browser?.close();
		server.stop(true);
	}
}

main().catch((error) => {
	console.error("❌ CLI export failed:", error instanceof Error ? error.message : error);
	process.exit(1);
});
