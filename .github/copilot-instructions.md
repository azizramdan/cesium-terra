# Cesium Terra - AI Agent Instructions

## Project Overview
This is a **Cesium 3D Tiles** dataset containing hierarchical geospatial terrain/building data organized as Level of Detail (LOD) structures. The data uses Batched 3D Model (`.b3dm`) format with JSON tileset hierarchies for efficient streaming and rendering in CesiumJS-based viewers.

## Architecture & Data Structure

### Tileset Hierarchy
- **Root tileset**: `tileset.json` - Entry point referencing child tilesets
- **Block tileset**: `Block/tileset.json` - Contains hierarchical LOD structure (L13-L21)

### File Organization
```
tileset.json              # Root tileset with global bounding volume
Block/
  ├── tileset.json        # LOD hierarchy starting at L13
  ├── Block_L13_1.b3dm    # Lowest detail parent tile
  ├── Block_L14_1.b3dm    
  ├── ...
  ├── Block_L21_*.b3dm    # Highest detail leaf tiles (16 tiles)
  ├── Block_L16_1.json    # Additional refinement metadata
  └── Block_L18_1.json
```
## Development Environment

### Runtime & Build
- **Runtime**: Bun (v1.3.0+) - Fast JavaScript runtime
- **Language**: TypeScript with strict mode enabled
- **Module system**: ESNext with Preserve mode (bundler-ready)

## Library Documentation
Always use Context7 MCP before write any code to make sure you are following the latest documentations.