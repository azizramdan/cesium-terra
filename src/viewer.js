// @ts-ignore - Cesium is loaded via script tag in HTML
const Cesium = window.Cesium;

// Configure Cesium base URL for assets
window.CESIUM_BASE_URL = '/node_modules/cesium/Build/Cesium/';

// Disable Ion - work completely offline without api.cesium.com
Cesium.Ion.defaultAccessToken = undefined;

async function initViewer() {
  const loadingElement = document.getElementById('loading');
  
  try {
    if (loadingElement) {
      loadingElement.classList.add('show');
    }
    
    // Initialize the Cesium Viewer - completely offline, no api.cesium.com
    const viewer = new Cesium.Viewer('cesiumContainer', {
      imageryProvider: false, // Disable all imagery - no external requests
      terrainProvider: undefined, // No terrain needed for local 3D tiles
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
    
    // Override Cesium.Resource._makeRequest to intercept at a lower level
    const originalMakeRequest = Cesium.Resource.prototype._makeRequest;
    Cesium.Resource.prototype._makeRequest = async function(options) {
      let url = this.url;
      
      // Check if this is a tileset or b3dm file (not from node_modules)
      if ((url.includes('.json') || url.includes('.b3dm')) && !url.includes('node_modules') && !url.includes('token=')) {
        const urlObj = new URL(url, window.location.origin);
        let path = urlObj.pathname;
        
        console.log(`🔑 Getting signed URL for: ${path}`);
        
        try {
          // Get signed URL from server
          const response = await window.fetch(`/assets?path=${encodeURIComponent(path)}`);
          const data = await response.json();
          
          if (data.url) {
            console.log(`✅ Got signed URL for: ${path}`);
            // Update this resource's URL to the signed one
            this.url = data.url;
          }
        } catch (error) {
          console.error(`❌ Failed to get signed URL for ${path}:`, error);
        }
      }
      
      // Call the original method with potentially updated URL
      return originalMakeRequest.call(this, options);
    };
    
    console.log(`📦 Loading tileset with request interceptor...`);
    
    // Load the 3D Tileset - all requests will now be intercepted
    const tileset = await Cesium.Cesium3DTileset.fromUrl('/tileset.json', {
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
