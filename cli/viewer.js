// @ts-ignore - Cesium loaded globally in HTML
const Cesium = window.Cesium;

window.CESIUM_BASE_URL = '/node_modules/cesium/Build/Cesium/';
Cesium.Ion.defaultAccessToken = undefined;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function rectangleFromBoundingSphere(boundingSphere, padding = 1.15) {
  const center = Cesium.Cartographic.fromCartesian(boundingSphere.center);
  const maxRadius = Cesium.Ellipsoid.WGS84.maximumRadius;
  const angularRadius = (boundingSphere.radius / maxRadius) * padding;

  return new Cesium.Rectangle(
    center.longitude - angularRadius,
    center.latitude - angularRadius,
    center.longitude + angularRadius,
    center.latitude + angularRadius,
  );
}

function rectangleFromRegion(region, padding = 1.05) {
  const west = region[0];
  const south = region[1];
  const east = region[2];
  const north = region[3];

  const cx = (west + east) * 0.5;
  const cy = (south + north) * 0.5;
  const halfW = Math.max((east - west) * 0.5 * padding, 1e-8);
  const halfH = Math.max((north - south) * 0.5 * padding, 1e-8);

  return new Cesium.Rectangle(cx - halfW, cy - halfH, cx + halfW, cy + halfH);
}

function rectangleFromTileset(tileset, padding = 1.05) {
  const region = tileset?.root?.boundingVolume?.region;
  if (Array.isArray(region) && region.length >= 4) {
    return rectangleFromRegion(region, padding);
  }
  return rectangleFromBoundingSphere(tileset.boundingSphere, padding);
}

function waitForMorphComplete(scene, timeoutMs = 4000) {
  return new Promise((resolve) => {
    let done = false;

    const timeout = setTimeout(() => {
      if (done) {
        return;
      }
      done = true;
      removeListener();
      resolve();
    }, timeoutMs);

    const removeListener = scene.morphComplete.addEventListener(() => {
      if (done) {
        return;
      }
      done = true;
      clearTimeout(timeout);
      removeListener();
      resolve();
    });
  });
}

async function switchSceneMode(scene, targetMode) {
  if (scene.mode === targetMode) {
    return;
  }

  const waitPromise = waitForMorphComplete(scene, 4000);
  if (targetMode === Cesium.SceneMode.SCENE2D) {
    scene.morphTo2D(0.0);
  } else if (targetMode === Cesium.SceneMode.SCENE3D) {
    scene.morphTo3D(0.0);
  }

  scene.completeMorph();
  await waitPromise;
}

function waitForPostRenderFrames(viewer, frameCount = 3) {
  return new Promise((resolve) => {
    let count = 0;
    const remove = viewer.scene.postRender.addEventListener(() => {
      count += 1;
      if (count >= frameCount) {
        remove();
        resolve();
      }
    });
    viewer.scene.requestRender();
  });
}

async function waitForTilesToSettle(viewer, tileset, timeoutMs = 25000) {
  const start = performance.now();
  while (!tileset.allTilesLoaded) {
    viewer.scene.requestRender();
    await sleep(100);
    if (performance.now() - start > timeoutMs) {
      break;
    }
  }
}

const viewer = new Cesium.Viewer('cliContainer', {
  imageryProvider: false,
  terrainProvider: undefined,
  baseLayerPicker: false,
  geocoder: false,
  homeButton: false,
  sceneModePicker: false,
  navigationHelpButton: false,
  animation: false,
  timeline: false,
  fullscreenButton: false,
  infoBox: false,
  selectionIndicator: false,
  contextOptions: {
    webgl: {
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    },
  },
});

viewer.scene.globe.show = false;
viewer.scene.skyAtmosphere.show = false;
viewer.scene.skyBox.show = false;
viewer.scene.backgroundColor = Cesium.Color.fromCssColorString('#1a1a1a');
viewer.scene.fog.enabled = false;
viewer.scene.fxaa = true;
viewer.scene.msaaSamples = 4;
viewer.resolutionScale = 1.0;
viewer.cesiumWidget.creditContainer.style.display = 'none';

window.runCliRender = async (options = {}) => {
  const {
    tileset,
    width = 4096,
    height = 4096,
    padding = 1.03,
    maxSSE = 0.5,
  } = options;

  if (!tileset) {
    throw new Error('Missing tileset URL');
  }

  const loadedTileset = await Cesium.Cesium3DTileset.fromUrl(tileset, {
    maximumScreenSpaceError: 2,
    skipLevelOfDetail: false,
    preferLeaves: true,
    dynamicScreenSpaceError: true,
    dynamicScreenSpaceErrorFactor: 4.0,
  });

  viewer.scene.primitives.removeAll();
  viewer.scene.primitives.add(loadedTileset);
  console.log(`Loaded tileset: ${tileset}`);

  await viewer.zoomTo(
    loadedTileset,
    new Cesium.HeadingPitchRange(
      0.0,
      Cesium.Math.toRadians(-30),
      Math.max(loadedTileset.boundingSphere.radius * 0.5, 100),
    ),
  );

  await switchSceneMode(viewer.scene, Cesium.SceneMode.SCENE2D);
  await waitForTilesToSettle(viewer, loadedTileset, 15000);

  const rectangle = rectangleFromTileset(loadedTileset, padding);
  const rectWidth = rectangle.east - rectangle.west;
  const rectHeight = rectangle.north - rectangle.south;
  const aspectRatio = rectWidth / rectHeight;
  const adjustedHeight = Number.isFinite(aspectRatio) && aspectRatio > 0
    ? Math.max(1, Math.round(width / aspectRatio))
    : height;

  const canvas = viewer.canvas;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${adjustedHeight}px`;
  canvas.width = width;
  canvas.height = adjustedHeight;
  viewer.resize();

  loadedTileset.maximumScreenSpaceError = maxSSE;

  viewer.camera.setView({ destination: rectangle });
  viewer.scene.requestRender();
  await waitForPostRenderFrames(viewer, 6);

  await waitForTilesToSettle(viewer, loadedTileset, 30000);
  await sleep(200);
  viewer.scene.requestRender();
  await waitForPostRenderFrames(viewer, 4);

  console.log(`Render complete. size=${width}x${adjustedHeight}`);

  return {
    width,
    height: adjustedHeight,
  };
};

window.__cliReady = true;
