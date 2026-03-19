import { join } from "node:path";
import { ThumbnailRenderer, defaultOutputFilename } from "./renderer";

function printUsage() {
	console.error("Usage: bun run index.ts <tileset-directory-or-tileset.json> [output-file]");
	console.error("Example: bun run index.ts ../input/20260318_terra_b3dms");
	console.error("Example: bun run index.ts ../input/20260318_terra_b3dms/tileset.json terrain.png");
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
	});

	try {
		await renderer.init();
		await renderer.getThumbnailMap(inputArg, outputPath, {
			width: 4096,
			height: 4096,
			padding: 1.15,
			maxSSE: 0.5,
			cropBackground: true,
			cropMarginRatio: 0.08,
		});
	} finally {
		await renderer.close();
	}
}

main().catch((error) => {
	console.error("❌ CLI export failed:", error instanceof Error ? error.message : error);
	process.exit(1);
});
