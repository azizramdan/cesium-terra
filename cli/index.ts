import { join } from "node:path";
import { ThumbnailRenderer, defaultOutputFilename } from "./renderer";

function printUsage() {
	console.log("Usage: bun run index.ts <tileset-directory-or-tileset.json> [output-file]");
	console.log("Example: bun run index.ts ../input/20260318_terra_b3dms");
	console.log("Example: bun run index.ts ../input/20260318_terra_b3dms/tileset.json terrain.png");
}

async function main() {
	const args = process.argv.slice(2);
	if (args.length === 0) {
		printUsage();
		process.exit(1);
	}

	const inputArg = args[0]!;
	const outputFileArg = args[1];
	const outputPath = outputFileArg
		? outputFileArg.toLowerCase().endsWith(".png")
			? outputFileArg
			: `${outputFileArg}.png`
		: join("output", defaultOutputFilename(inputArg));

	const renderer = new ThumbnailRenderer({
		outputDir: join(import.meta.dir, "output"),
		logViewerConsole: true,
	});

	try {
		await renderer.init();
		const result = await renderer.getThumbnailMap(inputArg, outputPath, {
			width: 4096,
			height: 4096,
			padding: 1.15,
			maxSSE: 0.5,
			cropBackground: true,
			cropMarginRatio: 0.08,
		});

		console.log(`✅ Saved image: ${result.outputPath}`);
		if (result.cropped) {
			console.log(`📐 Final size: ${result.width}x${result.height} (cropped from ${result.renderWidth}x${result.renderHeight})`);
		} else {
			console.log(`📐 Final size: ${result.width}x${result.height}`);
		}
		console.log(`⏱️ Duration: ${result.durationMs} ms`);
	} finally {
		await renderer.close();
	}
}

main().catch((error) => {
	console.error("❌ CLI export failed:", error instanceof Error ? error.message : error);
	process.exit(1);
});
