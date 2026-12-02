// 3D rock as a fixed background layer behind the page.
// Static render only: no animation, no scroll. Add ?debug to the URL
// to get OrbitControls for looking around.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const MODEL_URL = '/models/rock_v2.glb';
const DRACO_URL = 'https://www.gstatic.com/draco/versioned/decoders/1.5.7/';
const INSIDE_BRIGHTNESS = 1.5; // 1 = texture as exported
// Lowest roughness allowed. The roughness map gets squeezed into
// ROUGHNESS_MIN..1, so the glossiest spots get more matte too.
// 0 = roughness map as exported, 1 = fully matte.
const ROUGHNESS_MIN = 0.55;
const roughnessMin = { value: ROUGHNESS_MIN }; // shared shader uniform
const SPECULAR = 0.35; // strength of reflections, 1 = glTF default
// Faint light from all directions, like Blender's World. Without it,
// surfaces facing away from all 3 lights (e.g. the cube's bevels) go pure black.
const ENV_INTENSITY = 0.03;
// Soft shadows (PCF). Radius = blur in shadow-map pixels.
const SHADOW_MAP_SIZE = 2048;
const SHADOW_RADIUS = 20;
// Pushes the shadow test off the surface, as a share of the rock's radius.
// Too low = normal-mapped glints get shadowed on the low-poly mesh (same
// problem Blender's "shadow terminator" fixes). Too high = shadows detach
// from contacts. Values tuned by eye in ?debug.
const SHADOW_NORMAL_BIAS = 0.02;
const SHADOW_BIAS = -0.0097;
// Bloom: glow around the brightest spots.
// Threshold = how bright a pixel must be (before tone mapping) to glow.
const BLOOM_STRENGTH = 0.15;
const BLOOM_RADIUS = 0.25;
const BLOOM_THRESHOLD = 0.8;
// Anti-aliasing: 4x MSAA on the render target. Post-processing renders
// into its own buffer, where the renderer's `antialias` flag does nothing.
const MSAA_SAMPLES = 4;
const FOV = 40; // ~50mm lens, same as Blender
const FILL_HEIGHT = 0.65; // rock height as share of viewport height
const CAMERA_TILT = THREE.MathUtils.degToRad(10); // look down by ~10 degrees

export async function setupRock(): Promise<void> {
  const debug = new URLSearchParams(location.search).has('debug');

  // Canvas: fixed, full viewport, behind all content, ignores clicks.
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, {
    position: 'fixed',
    inset: '0',
    width: '100%',
    height: '100%',
    zIndex: '-1',
    pointerEvents: 'none',
  });
  document.body.prepend(canvas);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false, // MSAA happens in the post-processing target instead
    alpha: true,
  });
  renderer.setClearColor(0x000000, 0); // transparent, page bg shows through
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  // Blender's default view transform is AgX, use the same curve.
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 1000);

  // Lights from the Blender scene. Z is negated compared to the values
  // given, otherwise cold/warm end up on the wrong side vs. the reference.
  // Intensities tuned by eye (Blender area lights have falloff, these don't).
  // Colors are linear hex, same as the ?debug panel shows them.
  const main = new THREE.DirectionalLight(linear(0xe8edff), 0.25); // cool white key
  main.position.set(-14, -4.2, 16.5);
  const coldRim = new THREE.DirectionalLight(linear(0x4b4bff), 1.6);
  coldRim.position.set(9.1, -0.7, -2.7);
  const warmRim = new THREE.DirectionalLight(linear(0xffc06e), 4.25);
  warmRim.position.set(14.5, 16.5, 17);
  // Only the two strongest lights cast shadows. Each shadow light costs
  // one extra render pass.
  const shadowLights = [coldRim, warmRim];
  scene.add(main, coldRim, warmRim);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = ENV_INTENSITY;
  pmrem.dispose();

  // Load the model (Draco compressed).
  const draco = new DRACOLoader().setDecoderPath(DRACO_URL);
  const loader = new GLTFLoader().setDRACOLoader(draco);
  const gltf = await loader.loadAsync(MODEL_URL);
  draco.dispose();
  const rock = gltf.scene;
  const materials = fixMaterials(
    rock,
    renderer.capabilities.getMaxAnisotropy(),
  );

  // Center the model on the origin so framing does not depend on
  // where it sat in Blender.
  const box = new THREE.Box3().setFromObject(rock);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  rock.position.sub(center);
  scene.add(rock);

  // Every piece casts shadows and receives them, so the rock shadows itself.
  // This stays correct when the rock rotates or pieces break off.
  rock.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  const rockRadius = box.getBoundingSphere(new THREE.Sphere()).radius;
  for (const light of shadowLights) {
    light.castShadow = true;
    light.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
    light.shadow.radius = SHADOW_RADIUS;
    light.shadow.normalBias = SHADOW_NORMAL_BIAS * rockRadius;
    light.shadow.bias = SHADOW_BIAS;
    fitShadowCamera(light, rockRadius);
  }

  // The Blender camera looks along +Z (from the -Z side), so the cold
  // rim light ends up on the right of the frame and the warm one on the left.
  // Distance so the rock fills FILL_HEIGHT of the view height.
  const halfFov = THREE.MathUtils.degToRad(FOV / 2);
  const distance = size.y / (FILL_HEIGHT * 2 * Math.tan(halfFov)) + size.z / 2;
  camera.position.set(
    0,
    Math.sin(CAMERA_TILT) * distance,
    -Math.cos(CAMERA_TILT) * distance,
  );
  camera.lookAt(0, 0, 0);

  // Post-processing chain: scene -> bloom -> tone mapping + sRGB.
  // HalfFloat keeps highlights above 1.0 so bloom can pick them out.
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    samples: MSAA_SAMPLES,
  });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(1, 1),
    BLOOM_STRENGTH,
    BLOOM_RADIUS,
    BLOOM_THRESHOLD,
  );
  composer.addPass(bloom);
  composer.addPass(new OutputPass()); // applies AgX + exposure from renderer

  const render = (): void => composer.render();

  function resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    render();
  }
  window.addEventListener('resize', resize);
  resize();

  if (debug) {
    const { OrbitControls } =
      await import('three/examples/jsm/controls/OrbitControls.js');
    // Listen on the whole body, since page content covers the canvas.
    // Scroll wheel zooms instead of scrolling while in debug mode.
    const controls = new OrbitControls(camera, document.body);
    controls.target.set(0, 0, 0);
    controls.addEventListener('change', render);
    controls.update();
    // Temporary hook for headless experiments.
    Object.assign(window, {
      __rock: { scene, camera, controls, render, rock, bloom },
    });

    // Small panel to tune lights by eye. Copy the values into the code.
    const { GUI } =
      await import('three/examples/jsm/libs/lil-gui.module.min.js');
    const gui = new GUI({ title: 'Rock lights' });
    const lights = { main, coldRim, warmRim };
    for (const [name, light] of Object.entries(lights)) {
      const folder = gui.addFolder(name);
      folder.add(light, 'intensity', 0, 5, 0.05).onChange(render);
      folder.addColor(light, 'color').onChange(render);
      folder.add(light.position, 'x', -20, 20, 0.1).onChange(render);
      folder.add(light.position, 'y', -20, 20, 0.1).onChange(render);
      folder.add(light.position, 'z', -20, 20, 0.1).onChange(render);
    }
    {
      const refit = (): void => {
        for (const l of shadowLights) fitShadowCamera(l, rockRadius);
        render();
      };
      for (const c of gui.controllersRecursive()) {
        if (c.property === 'x' || c.property === 'y' || c.property === 'z') {
          c.onChange(refit);
        }
      }
      const sh = gui.addFolder('shadows');
      const params = {
        radius: SHADOW_RADIUS,
        normalBias: SHADOW_NORMAL_BIAS,
        bias: SHADOW_BIAS,
        warmRimShadow: true,
      };
      const applyShadow = (): void => {
        for (const l of shadowLights) {
          l.shadow.radius = params.radius;
          l.shadow.normalBias = params.normalBias * rockRadius;
          l.shadow.bias = params.bias;
        }
        warmRim.castShadow = params.warmRimShadow;
        render();
      };
      sh.add(params, 'radius', 0, 20, 0.5).onChange(applyShadow);
      sh.add(params, 'normalBias', 0, 0.15, 0.005).onChange(applyShadow);
      sh.add(params, 'bias', -0.01, 0.01, 0.0001).onChange(applyShadow);
      sh.add(params, 'warmRimShadow').onChange(applyShadow);
    }
    const look = {
      insideBrightness: INSIDE_BRIGHTNESS,
      roughnessMin: ROUGHNESS_MIN,
      specular: SPECULAR,
    };
    const applyLook = (): void => {
      for (const m of materials) {
        m.specularIntensity = look.specular;
        if (m.name === 'Rock_Inside') m.color.setScalar(look.insideBrightness);
      }
      roughnessMin.value = look.roughnessMin;
      render();
    };
    const mat = gui.addFolder('materials');
    mat.add(look, 'insideBrightness', 0, 4, 0.05).onChange(applyLook);
    mat.add(look, 'roughnessMin', 0, 1, 0.05).onChange(applyLook);
    mat.add(look, 'specular', 0, 1, 0.05).onChange(applyLook);
    mat
      .add(scene, 'environmentIntensity', 0, 1, 0.01)
      .name('env light')
      .onChange(render);
    const bl = gui.addFolder('bloom');
    bl.add(bloom, 'enabled').onChange(render);
    bl.add(bloom, 'strength', 0, 2, 0.01).onChange(render);
    bl.add(bloom, 'radius', 0, 1, 0.01).onChange(render);
    bl.add(bloom, 'threshold', 0, 2, 0.01).onChange(render);
    gui.add(renderer, 'toneMappingExposure', 0, 3, 0.05).onChange(render);
  }
}

// The export packed Rock_Outside's roughness map into the metalness
// channel (blue) and left roughness (green) at 1.0, so the rock came out
// fully matte and partly metallic. It also exported specular as 0.
// Rock_Inside's texture is packed correctly and uses the same roughness
// image and UVs, so Rock_Outside borrows its roughness map.
function fixMaterials(
  root: THREE.Object3D,
  anisotropy: number,
): THREE.MeshPhysicalMaterial[] {
  // Rock_Outside loads as MeshPhysicalMaterial (it uses the specular
  // extension), Rock_Inside as MeshStandardMaterial. Upgrade Rock_Inside so
  // both have a specular control.
  const materials = new Map<string, THREE.MeshPhysicalMaterial>();
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const m = obj.material;
    if (m instanceof THREE.MeshPhysicalMaterial) {
      materials.set(m.name, m);
    } else if (m instanceof THREE.MeshStandardMaterial) {
      const physical = new THREE.MeshPhysicalMaterial();
      THREE.MeshStandardMaterial.prototype.copy.call(physical, m);
      obj.material = physical;
      materials.set(physical.name, physical);
    }
  });

  const outside = materials.get('Rock_Outside');
  const inside = materials.get('Rock_Inside');
  if (outside && inside) {
    outside.roughnessMap = inside.roughnessMap;
    outside.metalnessMap = null;
    outside.metalness = 0;
  }
  // Brighten the cube and the cut face (multiplies the base color texture).
  if (inside) inside.color.setScalar(INSIDE_BRIGHTNESS);

  for (const m of materials.values()) {
    m.roughness = 1;
    m.onBeforeCompile = (shader) => {
      shader.uniforms.roughnessMin = roughnessMin;
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'uniform float roughnessMin;\nvoid main() {')
        .replace(
          'roughnessFactor *= texelRoughness.g;',
          'roughnessFactor *= mix(roughnessMin, 1.0, texelRoughness.g);',
        );
    };
    // Specular was exported as 0 on Rock_Outside, set it for both.
    m.specularIntensity = SPECULAR;
    // Sharper textures at steep viewing angles.
    for (const tex of [m.map, m.normalMap, m.roughnessMap]) {
      if (tex) tex.anisotropy = anisotropy;
    }
    m.needsUpdate = true;
  }
  return [...materials.values()];
}

function linear(hex: number): THREE.Color {
  return new THREE.Color().setHex(hex, THREE.LinearSRGBColorSpace);
}

// Fit a directional light's shadow camera tightly around the rock
// (centered at the origin), so the shadow map spends its pixels on the rock.
function fitShadowCamera(light: THREE.DirectionalLight, radius: number): void {
  const cam = light.shadow.camera;
  const r = radius * 1.05;
  const dist = light.position.length();
  cam.left = -r;
  cam.right = r;
  cam.top = r;
  cam.bottom = -r;
  cam.near = Math.max(0.01, dist - r);
  cam.far = dist + r;
  cam.updateProjectionMatrix();
}
