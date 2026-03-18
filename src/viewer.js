// @ts-ignore - Cesium is loaded via script tag in HTML
const Cesium = window.Cesium;

// Configure Cesium base URL for assets
window.CESIUM_BASE_URL = '/node_modules/cesium/Build/Cesium/';

// Disable Ion - work completely offline without api.cesium.com
Cesium.Ion.defaultAccessToken = undefined;

async function initViewer() {
  const loadingElement = document.getElementById('loading');
  const toolbarInfo = document.getElementById('toolbarInfo');
  const exportButton = document.getElementById('export2dBtn');
  let isExporting = false;

  function waitForMorphComplete(scene, timeoutMs = 4000) {
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) {
          return;
        }
        settled = true;
        removeListener();
        console.warn('⚠️ morphComplete timed out, continuing with current scene mode.');
        resolve();
      }, timeoutMs);

      const removeListener = scene.morphComplete.addEventListener(() => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        removeListener();
        resolve();
      });
    });
  }

  async function switchSceneMode(scene, targetMode) {
    if (scene.mode === targetMode) {
      return;
    }

    // Attach listener before morph to avoid missing instantaneous completion events.
    const waitPromise = waitForMorphComplete(scene, 4000);

    if (targetMode === Cesium.SceneMode.SCENE2D) {
      scene.morphTo2D(0.0);
    } else if (targetMode === Cesium.SceneMode.SCENE3D) {
      scene.morphTo3D(0.0);
    }

    // Force completion for zero-duration morph transitions.
    scene.completeMorph();
    await waitPromise;

    // Fallback: in some paths morphComplete may not fire, so poll mode briefly.
    const start = performance.now();
    while (scene.mode !== targetMode && performance.now() - start < 2000) {
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
  }

  function waitForPostRenderFrames(viewerInstance, frameCount = 2) {
    return new Promise((resolve) => {
      let rendered = 0;
      const removeListener = viewerInstance.scene.postRender.addEventListener(() => {
        rendered += 1;
        if (rendered >= frameCount) {
          removeListener();
          resolve();
        }
      });
      viewerInstance.scene.requestRender();
    });
  }

  async function waitForTilesToSettle(tileset, timeoutMs = 15000) {
    const start = performance.now();
    while (!tileset.allTilesLoaded) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      if (performance.now() - start > timeoutMs) {
        console.warn('⚠️ Timed out while waiting for all tiles to load. Exporting with currently loaded tiles.');
        break;
      }
    }
  }

  function rectangleFromBoundingSphere(boundingSphere, padding = 1.15) {
    const cartographicCenter = Cesium.Cartographic.fromCartesian(boundingSphere.center);
    const maxRadius = Cesium.Ellipsoid.WGS84.maximumRadius;
    const angularRadius = (boundingSphere.radius / maxRadius) * padding;

    const west = cartographicCenter.longitude - angularRadius;
    const south = cartographicCenter.latitude - angularRadius;
    const east = cartographicCenter.longitude + angularRadius;
    const north = cartographicCenter.latitude + angularRadius;

    return new Cesium.Rectangle(west, south, east, north);
  }

  async function exportTilesetAs2DImage(viewerInstance, tileset, options = {}) {
    const {
      width = 4096,
      height = 4096,
      filename = 'cesium-map-2d.png',
      padding = 1.15,
    } = options;

    const scene = viewerInstance.scene;
    const camera = viewerInstance.camera;
    const canvas = viewerInstance.canvas;
    const previousResolutionScale = viewerInstance.resolutionScale;
    const previousSceneMode = scene.mode;
    const previousSSE = tileset.maximumScreenSpaceError;
    const previousCanvasWidth = canvas.width;
    const previousCanvasHeight = canvas.height;

    // Save camera state so export does not permanently change user navigation.
    const previousCamera = {
      destination: camera.positionWC.clone(),
      direction: camera.directionWC.clone(),
      up: camera.upWC.clone(),
    };

    try {
      isExporting = true;

      if (toolbarInfo) {
        toolbarInfo.textContent = 'Preparing high-quality 2D export...';
      }

      if (scene.mode !== Cesium.SceneMode.SCENE2D) {
        console.log(`📐 Morphing to 2D for export (current mode: ${scene.mode})...`);
        await switchSceneMode(scene, Cesium.SceneMode.SCENE2D);
      }

      console.log('📥 Waiting for tiles to settle...');
      await waitForTilesToSettle(tileset);

      // Compute framing rectangle from tileset bounds
      const rectangle = rectangleFromBoundingSphere(tileset.boundingSphere, padding);
      console.log(`📍 Framing rectangle: west=${rectangle.west.toFixed(4)}, south=${rectangle.south.toFixed(4)}, east=${rectangle.east.toFixed(4)}, north=${rectangle.north.toFixed(4)}`);

      // Calculate aspect ratio and adjust export height to prevent distortion
      const rectWidth = rectangle.east - rectangle.west;
      const rectHeight = rectangle.north - rectangle.south;
      const aspectRatio = rectWidth / rectHeight;
      const adjustedHeight = Math.round(width / aspectRatio);
      console.log(`📐 Tileset aspect ratio: ${aspectRatio.toFixed(3)} (width=${rectWidth.toFixed(4)}, height=${rectHeight.toFixed(4)})`);
      console.log(`📐 Adjusted export dimensions: ${width}x${adjustedHeight} (from ${width}x${height})`);

      // Resize canvas to export dimensions for true pixel-perfect capture
      console.log(`🖥️ Resizing canvas from ${canvas.width}x${canvas.height} to ${width}x${adjustedHeight}...`);
      
      // Set both CSS display size and drawing surface size
      canvas.style.width = `${width}px`;
      canvas.style.height = `${adjustedHeight}px`;
      canvas.width = width;
      canvas.height = adjustedHeight;
      
      // Critical: notify Cesium of canvas resize so viewport and projection matrix update
      viewerInstance.resize();
      console.log(`✔️ Canvas resize synchronized with viewer. Canvas now ${canvas.width}x${canvas.height}.`);
      
      // Lower screen-space error during export to force highest LOD tiles to load
      tileset.maximumScreenSpaceError = 0.5; // Very low for maximum detail
      console.log(`📊 Lowered screen-space error to ${tileset.maximumScreenSpaceError} for maximum tile detail`);

      // Frame the full extent into the new canvas
      camera.setView({ destination: rectangle });
      scene.requestRender();
      console.log('⏳ Rendering frames to sync camera...');
      await waitForPostRenderFrames(viewerInstance, 5);

      // Wait for tiles at new LOD to load into the new canvas size
      console.log('💾 Waiting for high-detail tiles to load...');
      await waitForTilesToSettle(tileset, 25000);

      // Final render sync before capture
      console.log('🎬 Final render pass...');
      scene.requestRender();
      await waitForPostRenderFrames(viewerInstance, 3);

      // Capture the final rendered frame
      console.log('📸 Capturing image data...');
      const imageDataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = imageDataUrl;
      link.download = filename;
      link.click();

      if (toolbarInfo) {
        toolbarInfo.textContent = `✅ Exported ${width}x${adjustedHeight} 2D PNG (check Downloads)`; 
      }

      console.log(`🖼️ Exported 2D image: ${filename} (${width}x${adjustedHeight})`);
    } finally {
      isExporting = false;

      // Restore canvas size and CSS
      console.log(`🔄 Restoring canvas size to ${previousCanvasWidth}x${previousCanvasHeight}...`);
      canvas.width = previousCanvasWidth;
      canvas.height = previousCanvasHeight;
      canvas.style.width = '';
      canvas.style.height = '';

      tileset.maximumScreenSpaceError = previousSSE;
      viewerInstance.resolutionScale = previousResolutionScale;

      if (previousSceneMode !== Cesium.SceneMode.SCENE2D) {
        await switchSceneMode(scene, Cesium.SceneMode.SCENE3D);
      }

      // Re-sync viewer after restoring canvas
      viewerInstance.resize();

      camera.setView({
        destination: previousCamera.destination,
        orientation: {
          direction: previousCamera.direction,
          up: previousCamera.up,
        },
      });
      scene.requestRender();
    }
  }
  
  try {
    if (loadingElement) {
      loadingElement.classList.add('show');
    }
    
    // Initialize the Cesium Viewer - completely offline, no api.cesium.com
    const viewer = new Cesium.Viewer('cesiumContainer', {
      imageryProvider: false, // Disable all imagery - no external requests
      terrainProvider: undefined, // No terrain needed for local 3D tiles
      contextOptions: {
        webgl: {
          preserveDrawingBuffer: true,
        },
      },
      baseLayerPicker: false,
      geocoder: false,
      homeButton: true,
      sceneModePicker: true,
      navigationHelpButton: true,
      animation: false,
      timeline: false,
      fullscreenButton: true,
      infoBox: true,
      selectionIndicator: true,
    });
    
    // Set scene options - disable globe for better view of local tiles
    viewer.scene.globe.show = false;
    viewer.scene.skyAtmosphere.show = false;
    viewer.scene.skyBox.show = false; // Hide space background
    viewer.scene.backgroundColor = Cesium.Color.fromCssColorString('#1a1a1a'); // Dark background
    
    // Improve rendering quality
    viewer.scene.fog.enabled = false;
    viewer.scene.fxaa = true; // Enable anti-aliasing for sharper edges
    viewer.resolutionScale = window.devicePixelRatio || 1.0; // Use device pixel ratio for sharp rendering
    viewer.scene.msaaSamples = 4; // Multi-sampling for better quality
    
    console.log('📦 Loading 3D Tileset...');
    
    // Support dynamic tileset selection via URL query parameter
    const urlParams = new URL(window.location.href);
    const tilesetUrl = urlParams.searchParams.get('tileset') || '/tileset.json';
    
    // Tileset URL options:
    // Option 1: Local files (default)
    //   ?tileset=/tileset.json
    //   ?tileset=/input/20260318_terra_b3dms/tileset.json
    //
    // Option 2: S3 public bucket
    //   ?tileset=https://your-bucket.s3.amazonaws.com/path/to/tileset.json
    //
    // Option 3: S3 with CloudFront CDN
    //   ?tileset=https://your-cloudfront-domain.cloudfront.net/tileset.json
    //
    // Option 4: S3 with signed URLs (for private buckets)
    //   ?tileset=https://your-bucket.s3.amazonaws.com/tileset.json?X-Amz-Algorithm=...
    
    console.log(`📦 Loading from: ${tilesetUrl}`);
    
    // Load the 3D Tileset with maximum quality settings
    const tileset = await Cesium.Cesium3DTileset.fromUrl(tilesetUrl, {
      debugShowBoundingVolume: false,
      debugShowContentBoundingVolume: false,
      debugShowGeometricError: false,
      maximumScreenSpaceError: 2, // Much lower for maximum sharpness (1-4 is very high quality)
      skipLevelOfDetail: false,
      preferLeaves: true, // Load high-detail tiles sooner
      dynamicScreenSpaceError: true, // Adjust quality based on movement
      dynamicScreenSpaceErrorFactor: 4.0,
    });
    
    // Add tileset to the scene
    viewer.scene.primitives.add(tileset);
    
    console.log('✅ 3D Tileset loaded successfully');
    console.log('📊 Tileset bounds:', tileset.boundingSphere);
    
    // Zoom to the tileset with appropriate camera angle - much closer view
    await viewer.zoomTo(
      tileset,
      new Cesium.HeadingPitchRange(
        0.0,                                    // heading (0 = north)
        Cesium.Math.toRadians(-30),            // pitch (looking down at 30°)
        Math.max(tileset.boundingSphere.radius * 0.5, 100)  // Much closer distance
      )
    );
    
    console.log('🎥 Camera positioned to view tileset');
    
    // Override home button to return to tileset view
    viewer.homeButton.viewModel.command.beforeExecute.addEventListener((e) => {
      e.cancel = true; // Cancel default home action
      viewer.zoomTo(
        tileset,
        new Cesium.HeadingPitchRange(
          0.0,
          Cesium.Math.toRadians(-30),
          Math.max(tileset.boundingSphere.radius * 0.5, 100)
        )
      );
    });
    
    // Handle scene mode changes to keep tileset in view
    viewer.scene.morphComplete.addEventListener(() => {
      if (isExporting) {
        return;
      }

      // Force scene update and re-zoom to tileset after mode change
      viewer.scene.requestRender();
      tileset.show = false;
      tileset.show = true;
      
      viewer.flyTo(tileset, {
        duration: 0.5,
        offset: new Cesium.HeadingPitchRange(
          0.0,
          Cesium.Math.toRadians(-30),
          Math.max(tileset.boundingSphere.radius * 0.5, 100)
        )
      });
    });
    
    // Optional: Log tile loading progress
    let tilesLoaded = 0;
    tileset.tileLoad.addEventListener((tile) => {
      tilesLoaded++;
      if (tilesLoaded % 10 === 0) {
        console.log(`📥 Loaded ${tilesLoaded} tiles`);
      }
    });
    
    // Optional: Handle tile load errors
    tileset.tileFailed.addEventListener((error) => {
      console.error('❌ Tile load failed:', error);
    });
    
    // Hide loading indicator
    if (loadingElement) {
      setTimeout(() => {
        loadingElement.classList.remove('show');
      }, 1000);
    }

    window.viewer = viewer; // Expose viewer for debugging

    window.exportTilesetAs2DImage = (options) => exportTilesetAs2DImage(viewer, tileset, options);

    if (exportButton) {
      exportButton.addEventListener('click', async () => {
        exportButton.disabled = true;
        try {
          await exportTilesetAs2DImage(viewer, tileset, {
            width: 4096,
            height: 4096,
            filename: 'cesium-map-2d.png',
          });
        } catch (error) {
          console.error('❌ Failed to export 2D image:', error);
          if (toolbarInfo) {
            toolbarInfo.textContent = `Export failed: ${error.message}`;
          }
        } finally {
          exportButton.disabled = false;
        }
      });
    }

    const url = new URL(window.location.href);
    const shouldAutoExport = url.searchParams.get('export') === '1';
    if (shouldAutoExport) {
      const width = Number(url.searchParams.get('width')) || 4096;
      const height = Number(url.searchParams.get('height')) || 4096;
      const filename = url.searchParams.get('filename') || 'cesium-map-2d.png';

      await exportTilesetAs2DImage(viewer, tileset, { width, height, filename });
    }
    
    
  } catch (error) {
    console.error('❌ Error initializing viewer:', error);
    
    if (loadingElement) {
      loadingElement.textContent = `Error: ${error.message}`;
      loadingElement.style.background = 'rgba(200, 0, 0, 0.9)';
    }
    
    throw error;
  }
}

// Initialize viewer when page loads
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initViewer);
} else {
  initViewer();
}
