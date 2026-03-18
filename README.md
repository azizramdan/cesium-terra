# Cesium Terra - 3D Tiles Viewer

A simple web-based viewer for Cesium 3D Tiles datasets built with Bun and TypeScript.

## Features

- 🌍 Interactive 3D globe visualization using CesiumJS
- 📦 Hierarchical LOD (Level of Detail) support for efficient streaming
- 🎯 Automatic camera positioning to view tilesets
- ⚡ Fast development server powered by Bun
- 🔧 TypeScript support with type definitions

## Project Structure

```
cesium-terra/
├── tileset.json           # Root tileset entry point
├── Block/                 # 3D Tiles data (LOD levels L13-L21)
│   ├── tileset.json       # Block tileset hierarchy
│   └── Block_L*.b3dm      # Batched 3D Model tiles
├── index.html             # HTML viewer interface
├── src/
│   ├── server.ts          # Bun HTTP server
│   └── viewer.js          # Cesium viewer initialization
└── index.ts               # Application entry point
```

## Installation

Install dependencies:

```bash
bun install
```

## Usage

Start the development server:

```bash
bun run index.ts
```

The viewer will be available at **http://localhost:3000**

### Load Different Tilesets

Pass the `tileset` URL parameter to load alternative datasets (no code changes needed):

```text
http://localhost:3000/?tileset=/tileset.json
http://localhost:3000/?tileset=/input/20260318_terra_b3dms/tileset.json
http://localhost:3000/?tileset=https://your-bucket.s3.amazonaws.com/path/to/tileset.json
```

The default is `/tileset.json`. The export function automatically adapts to any tileset's dimensions and aspect ratio.

### Export Full-Extent 2D PNG

The viewer now supports exporting the tileset as a full-extent 2D image (not just the visible viewport crop).

- Use the `Export 2D PNG` button in the top-left toolbar.
- Or trigger auto-export with URL query params:

```text
http://localhost:3000/?export=1&width=4096&height=4096&filename=terrain-2d.png
```

Notes:
- Export temporarily morphs the scene to 2D and frames the full tileset bounds.
- Output resolution is controlled by `width` and `height`.

The server will:
- Serve the HTML viewer interface
- Provide access to CesiumJS assets
- Stream 3D Tiles data with proper MIME types
- Enable CORS for local development

## 3D Tiles Dataset

This project contains a hierarchical 3D Tiles dataset in the `Block/` folder:

- **Format**: Batched 3D Model (`.b3dm`)
- **LOD Levels**: L13 (lowest detail) to L21 (highest detail)
- **Coordinate System**: ECEF (Earth-Centered, Earth-Fixed)
- **Refinement Strategy**: REPLACE (parent tiles replaced by children)

The tileset uses a quadtree structure for progressive loading based on viewer distance.

## Configuration

### Cesium Ion Token

The viewer uses Cesium's default public Ion token for development. For production use, you can:

1. Get a free token at [cesium.com/ion](https://cesium.com/ion)
2. Update the token in `src/viewer.js`:

```javascript
Cesium.Ion.defaultAccessToken = 'your_token_here';
```

### Viewer Options

Modify viewer settings in `src/viewer.js`:

```javascript
const viewer = new Cesium.Viewer('cesiumContainer', {
  maximumScreenSpaceError: 16,  // Lower = higher quality (slower)
  debugShowBoundingVolume: true, // Show bounding boxes for debugging
});
```

## Development

Built with:
- [Bun](https://bun.sh) v1.3.0+ - Fast JavaScript runtime
- [CesiumJS](https://cesium.com/cesiumjs/) v1.135.0 - 3D geospatial platform
- TypeScript 5.9+

## Troubleshooting

**Tiles not loading?**
- Check browser console for CORS errors
- Ensure the server is running on port 3000
- Verify `tileset.json` and `Block/` files exist

**Performance issues?**
- Increase `maximumScreenSpaceError` in viewer.js (e.g., 32 or 64)
- Check GPU/WebGL support in your browser

**Camera not positioned correctly?**
- The tileset coordinates are in ECEF format
- Automatic zoom should position the camera to view the entire dataset
