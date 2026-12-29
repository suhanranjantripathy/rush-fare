import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CityNav } from './CityNav';
import {
  AVENUE_CENTERS,
  BuildingDistrict,
  BuildingSpec,
  generateProceduralCity,
  RIVER_Z_MAX,
  RIVER_Z_MIN,
  ROAD_HALF_W,
} from './ProceduralCity';

interface ModelPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  localMatrix: THREE.Matrix4;
}

interface BuildingTemplate {
  sizeX: number;
  sizeY: number;
  sizeZ: number;
  parts: ModelPart[];
}

const DISTRICT_MODELS: Record<BuildingDistrict, string[]> = {
  skyscraper: [
    '/models/buildings/Building1_Large.glb',
    '/models/buildings/Building2_Large.glb',
    '/models/buildings/Building3_Big.glb',
    '/models/buildings/6Story_Stack_Mat.glb',
    '/models/buildings/4Story_Center_Mat.glb',
  ],
  mall: [
    '/models/buildings/4Story_Wide_2Doors_Roof_Mat.glb',
    '/models/buildings/2Story_Wide_2Doors_Mat.glb',
    '/models/buildings/2Story_Columns_Mat.glb',
    '/models/buildings/2Story_Sign_Mat.glb',
    '/models/buildings/1Story_Sign_Mat.glb',
  ],
  neighborhood: [
    '/models/buildings/3Story_Balcony_Mat.glb',
    '/models/buildings/2Story_Balcony_Mat.glb',
    '/models/buildings/Building4.glb',
    '/models/buildings/House1.glb',
    '/models/buildings/House2.glb',
  ],
};

async function loadBuildingTemplate(loader: GLTFLoader, url: string): Promise<BuildingTemplate> {
  const gltf = await loader.loadAsync(url);
  const root = gltf.scene;
  root.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const normMat = new THREE.Matrix4().makeTranslation(-center.x, -box.min.y, -center.z);

  const parts: ModelPart[] = [];
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      const localMatrix = new THREE.Matrix4().multiplyMatrices(normMat, mesh.matrixWorld);
      parts.push({
        geometry: mesh.geometry,
        material: mesh.material,
        localMatrix,
      });
    }
  });

  return {
    sizeX: Math.max(0.1, size.x),
    sizeY: Math.max(0.1, size.y),
    sizeZ: Math.max(0.1, size.z),
    parts,
  };
}

export interface LoadedCity {
  group: THREE.Group;
  waterMesh: THREE.Mesh;
  updateWater: (timeSec: number) => void;
}

function makeCanvas(size = 256): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return [canvas, canvas.getContext('2d')!];
}

function toTexture(canvas: HTMLCanvasElement, srgb = false, clampU = false): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = clampU ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  const isMobile = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 820;
  tex.anisotropy = isMobile ? 2 : 8;
  return tex;
}

function createFacadePBR() {
  const [albedoC, aCtx] = makeCanvas(256);
  const [roughC, rCtx] = makeCanvas(256);
  const [metalC, mCtx] = makeCanvas(256);
  const [bumpC, bCtx] = makeCanvas(256);

  // Concrete facade base: matte, non-metallic, raised
  aCtx.fillStyle = '#c8c3b8';
  aCtx.fillRect(0, 0, 256, 256);
  rCtx.fillStyle = '#dcdcdc'; // ~0.86 roughness
  rCtx.fillRect(0, 0, 256, 256);
  mCtx.fillStyle = '#141414'; // ~0.08 metalness
  mCtx.fillRect(0, 0, 256, 256);
  bCtx.fillStyle = '#d8d8d8'; // raised concrete
  bCtx.fillRect(0, 0, 256, 256);

  const floors = 8;
  const cols = 8;
  const cellW = 256 / cols;
  const cellH = 256 / floors;

  for (let r = 0; r < floors; r++) {
    // Floor slab band
    aCtx.fillStyle = r % 2 === 0 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.06)';
    aCtx.fillRect(0, r * cellH, 256, 4);
    bCtx.fillStyle = '#ffffff';
    bCtx.fillRect(0, r * cellH, 256, 3);

    for (let c = 0; c < cols; c++) {
      const lit = ((r * 31 + c * 17) % 10) < 3;
      const warm = ((r * 13 + c * 29) % 3) !== 0;
      const x = c * cellW + 5;
      const y = r * cellH + 6;
      const w = cellW - 10;
      const h = cellH - 12;

      // Window glass: smooth (low roughness), reflective (higher metalness), recessed (darker bump)
      aCtx.fillStyle = lit ? (warm ? '#ffd894' : '#9ad8ff') : '#2c3e52';
      aCtx.fillRect(x, y, w, h);
      aCtx.fillStyle = 'rgba(255,255,255,0.22)';
      aCtx.fillRect(x, y, w * 0.32, h);

      rCtx.fillStyle = '#242424'; // ~0.14 glossy glass
      rCtx.fillRect(x, y, w, h);
      mCtx.fillStyle = '#9e9e9e'; // ~0.62 metallic glass reflection
      mCtx.fillRect(x, y, w, h);
      bCtx.fillStyle = '#404040'; // recessed pane
      bCtx.fillRect(x, y, w, h);
    }
  }

  return {
    map: toTexture(albedoC, true),
    roughnessMap: toTexture(roughC, false),
    metalnessMap: toTexture(metalC, false),
    bumpMap: toTexture(bumpC, false),
  };
}

function createSidewalkPBR() {
  const [albedoC, aCtx] = makeCanvas(256);
  const [roughC, rCtx] = makeCanvas(256);
  const [bumpC, bCtx] = makeCanvas(256);

  aCtx.fillStyle = '#3b424c';
  aCtx.fillRect(0, 0, 256, 256);
  rCtx.fillStyle = '#d8d8d8';
  rCtx.fillRect(0, 0, 256, 256);
  bCtx.fillStyle = '#b8b8b8';
  bCtx.fillRect(0, 0, 256, 256);

  // Paving tile grid
  aCtx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
  aCtx.lineWidth = 2;
  bCtx.strokeStyle = '#606060';
  bCtx.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) {
    aCtx.beginPath(); aCtx.moveTo(i, 0); aCtx.lineTo(i, 256); aCtx.stroke();
    aCtx.beginPath(); aCtx.moveTo(0, i); aCtx.lineTo(256, i); aCtx.stroke();
    bCtx.beginPath(); bCtx.moveTo(i, 0); bCtx.lineTo(i, 256); bCtx.stroke();
    bCtx.beginPath(); bCtx.moveTo(0, i); bCtx.lineTo(256, i); bCtx.stroke();
  }

  for (let i = 0; i < 4000; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const v = 50 + Math.floor(Math.random() * 28);
    aCtx.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
    aCtx.fillRect(x, y, 2, 2);
    const rv = 190 + Math.floor(Math.random() * 55);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(x, y, 2, 2);
  }

  return {
    map: toTexture(albedoC, true),
    roughnessMap: toTexture(roughC, false),
    bumpMap: toTexture(bumpC, false),
  };
}

function createRoadPBR() {
  const [albedoC, aCtx] = makeCanvas(256);
  const [roughC, rCtx] = makeCanvas(256);
  const [bumpC, bCtx] = makeCanvas(256);

  // Dark road asphalt
  aCtx.fillStyle = '#1b1f26';
  aCtx.fillRect(0, 0, 256, 256);
  rCtx.fillStyle = '#c8c8c8'; // ~0.78 base asphalt roughness
  rCtx.fillRect(0, 0, 256, 256);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 256, 256);

  // Subtle smoother tire-worn lane tracks
  rCtx.fillStyle = '#929292';
  rCtx.fillRect(36, 0, 26, 256);
  rCtx.fillRect(88, 0, 26, 256);
  rCtx.fillRect(142, 0, 26, 256);
  rCtx.fillRect(194, 0, 26, 256);

  for (let i = 0; i < 3500; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const v = 22 + Math.floor(Math.random() * 20);
    aCtx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    aCtx.fillRect(x, y, 2, 2);
    const bv = 100 + Math.floor(Math.random() * 56);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  // Raised concrete curb shoulders
  aCtx.fillStyle = '#474f5c';
  aCtx.fillRect(0, 0, 14, 256);
  aCtx.fillRect(242, 0, 14, 256);
  rCtx.fillStyle = '#ededed';
  rCtx.fillRect(0, 0, 14, 256);
  rCtx.fillRect(242, 0, 14, 256);
  bCtx.fillStyle = '#ffffff';
  bCtx.fillRect(0, 0, 14, 256);
  bCtx.fillRect(242, 0, 14, 256);

  // Painted edge lines, lane dividers & double yellow median (slightly glossier paint)
  aCtx.fillStyle = '#e2e8f0';
  aCtx.fillRect(16, 0, 5, 256);
  aCtx.fillRect(235, 0, 5, 256);
  rCtx.fillStyle = '#888888';
  rCtx.fillRect(16, 0, 5, 256);
  rCtx.fillRect(235, 0, 5, 256);

  aCtx.fillStyle = 'rgba(241, 245, 249, 0.82)';
  for (let y = 12; y < 256; y += 64) {
    aCtx.fillRect(72, y, 4, 34);
    aCtx.fillRect(180, y, 4, 34);
    rCtx.fillRect(72, y, 4, 34);
    rCtx.fillRect(180, y, 4, 34);
  }

  aCtx.fillStyle = '#facc15';
  aCtx.fillRect(123, 0, 4, 256);
  aCtx.fillRect(129, 0, 4, 256);
  rCtx.fillRect(123, 0, 4, 256);
  rCtx.fillRect(129, 0, 4, 256);

  return {
    map: toTexture(albedoC, true, true),
    roughnessMap: toTexture(roughC, false, true),
    bumpMap: toTexture(bumpC, false, true),
  };
}

function createParkPBR() {
  const [albedoC, aCtx] = makeCanvas(256);
  const [bumpC, bCtx] = makeCanvas(256);

  aCtx.fillStyle = '#2d6a4f';
  aCtx.fillRect(0, 0, 256, 256);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 4500; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const g = 88 + Math.floor(Math.random() * 44);
    aCtx.fillStyle = `rgb(38, ${g}, 68)`;
    aCtx.fillRect(x, y, 2, 2);
    const bv = 90 + Math.floor(Math.random() * 80);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  return {
    map: toTexture(albedoC, true),
    bumpMap: toTexture(bumpC, false),
  };
}

function createWaterNormalMap(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256);
  const img = ctx.createImageData(256, 256);
  const d = img.data;
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = (x / 256) * Math.PI * 2;
      const v = (y / 256) * Math.PI * 2;
      const nx = Math.sin(u * 3 + Math.cos(v * 2)) * 0.28 + Math.cos(u * 7 - v * 5) * 0.14;
      const ny = Math.cos(v * 4 + Math.sin(u * 3)) * 0.28 + Math.sin(v * 6 + u * 4) * 0.14;
      const idx = (y * 256 + x) * 4;
      d[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[idx + 2] = 245;
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = toTexture(canvas, false);
  tex.repeat.set(36, 36);
  return tex;
}

const EW_ROAD_CENTERS = [-720, -360, 0, 340, 760];
const NS_ROAD_CENTERS = [-680, -240, 220, 680];

function nearestCenter(val: number, centers: number[]): number {
  let best = centers[0];
  let bestD = Math.abs(val - best);
  for (let i = 1; i < centers.length; i++) {
    const d = Math.abs(val - centers[i]);
    if (d < bestD) {
      bestD = d;
      best = centers[i];
    }
  }
  return best;
}

function applyRoadUVs(geometry: THREE.BufferGeometry, roadWidth = 26) {
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y < 0.085) {
      // E-W road (runs along X, width across Z)
      const cz = nearestCenter(z, EW_ROAD_CENTERS);
      uvs[i * 2] = (z - cz) / roadWidth + 0.5;
      uvs[i * 2 + 1] = x / 28;
    } else {
      // N-S road (runs along Z, width across X)
      const cx = nearestCenter(x, NS_ROAD_CENTERS);
      uvs[i * 2] = (x - cx) / roadWidth + 0.5;
      uvs[i * 2 + 1] = z / 28;
    }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

/**
 * Generates planar/box UVs from world-space positions so buildings get
 * crisp realistic lit windows even though the original STL has no UVs.
 */
function applyBoxUVs(geometry: THREE.BufferGeometry, tileSize = 18) {
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
  const idx = geometry.getIndex();
  const uvs = new Float32Array(pos.count * 2);

  // Compute approximate per-vertex normal direction using faces
  geometry.computeVertexNormals();
  const norm = geometry.getAttribute('normal') as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const nz = Math.abs(norm.getZ(i));

    if (nx > nz) {
      uvs[i * 2] = z / tileSize;
      uvs[i * 2 + 1] = y / tileSize;
    } else {
      uvs[i * 2] = x / tileSize;
      uvs[i * 2 + 1] = y / tileSize;
    }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (idx) {
    // keep index
  }
}

function applyGroundUVs(geometry: THREE.BufferGeometry, tileSize = 16) {
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uvs[i * 2] = pos.getX(i) / tileSize;
    uvs[i * 2 + 1] = pos.getZ(i) / tileSize;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

export async function loadMumbaiCity(
  _url = '',
  onProgress?: (p: number) => void,
  _nav?: CityNav
): Promise<LoadedCity> {
  onProgress?.(0.2);
  const isMobile = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 820;
  const layout = generateProceduralCity();
  const group = new THREE.Group();

  // 1. Base urban sidewalk / ground plane (PBR concrete tiles)
  const sidewalkPBR = createSidewalkPBR();
  sidewalkPBR.map.repeat.set(140, 140);
  sidewalkPBR.roughnessMap.repeat.set(140, 140);
  sidewalkPBR.bumpMap.repeat.set(140, 140);
  const groundMat = new THREE.MeshStandardMaterial({
    map: sidewalkPBR.map,
    ...(isMobile
      ? { roughness: 0.92 }
      : {
          roughnessMap: sidewalkPBR.roughnessMap,
          bumpMap: sidewalkPBR.bumpMap,
          bumpScale: 0.14,
          roughness: 1.0,
        }),
    metalness: 0.04,
  });

  // North of river & South of river ground slabs so the river channel is cleanly visible
  const northD = 1200 + RIVER_Z_MIN;
  const northGround = new THREE.Mesh(new THREE.PlaneGeometry(2400, northD), groundMat);
  northGround.rotation.x = -Math.PI / 2;
  northGround.position.set(0, 0, (-1200 + RIVER_Z_MIN) * 0.5);
  northGround.receiveShadow = true;
  group.add(northGround);

  const southD = 1200 - RIVER_Z_MAX;
  const southGround = new THREE.Mesh(new THREE.PlaneGeometry(2400, southD), groundMat);
  southGround.rotation.x = -Math.PI / 2;
  southGround.position.set(0, 0, (1200 + RIVER_Z_MAX) * 0.5);
  southGround.receiveShadow = true;
  group.add(southGround);

  // 2. Shimmering River Water Plane with animated PBR normal map
  const waterNormal = createWaterNormalMap();
  const waterGeom = new THREE.PlaneGeometry(2400, 2400, 16, 16);
  waterGeom.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    color: '#186a87',
    emissive: '#06202e',
    emissiveIntensity: 0.4,
    normalMap: waterNormal,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.14,
    metalness: 0.75,
  });
  const waterMesh = new THREE.Mesh(waterGeom, waterMat);
  waterMesh.position.y = -1.2;
  group.add(waterMesh);

  // 3. Parks (Oval Maidan / Central Park with PBR turf)
  const parkPBR = createParkPBR();
  parkPBR.map.repeat.set(16, 16);
  parkPBR.bumpMap.repeat.set(16, 16);
  const parkMat = new THREE.MeshStandardMaterial({
    map: parkPBR.map,
    bumpMap: parkPBR.bumpMap,
    bumpScale: 0.18,
    roughness: 0.94,
    metalness: 0.02,
  });
  for (const p of layout.parks) {
    const pm = new THREE.Mesh(new THREE.PlaneGeometry(p.w, p.d), parkMat);
    pm.rotation.x = -Math.PI / 2;
    pm.position.set(p.x, 0.03, p.z);
    pm.receiveShadow = true;
    group.add(pm);
  }

  onProgress?.(0.45);

  // 4. Non-overlapping Road Network (PBR asphalt + tire tracks + curb bump)
  const roadPBR = createRoadPBR();
  const roadMat = new THREE.MeshStandardMaterial({
    map: roadPBR.map,
    ...(isMobile
      ? { roughness: 0.85 }
      : {
          roughnessMap: roadPBR.roughnessMap,
          bumpMap: roadPBR.bumpMap,
          bumpScale: 0.12,
          roughness: 1.0,
        }),
    metalness: 0.06,
  });
  const interMat = new THREE.MeshStandardMaterial({
    color: '#1b1f26',
    roughness: 0.88,
    metalness: 0.05,
  });

  const roadW = ROAD_HALF_W * 2;
  const segLen = AVENUE_CENTERS[1] - AVENUE_CENTERS[0] - roadW; // 240 - 24 = 216m

  // E-W segments between intersections
  const ewSegGeom = new THREE.PlaneGeometry(roadW, segLen);
  ewSegGeom.rotateX(-Math.PI / 2);
  ewSegGeom.rotateY(Math.PI / 2);
  // Tile V along 216m
  const ewUv = ewSegGeom.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < ewUv.count; i++) {
    ewUv.setY(i, ewUv.getY(i) * (segLen / 28));
  }

  const ewCount = AVENUE_CENTERS.length * (AVENUE_CENTERS.length - 1);
  const ewInst = new THREE.InstancedMesh(ewSegGeom, roadMat, ewCount);
  ewInst.receiveShadow = true;

  // N-S segments between intersections
  const nsSegGeom = new THREE.PlaneGeometry(roadW, segLen);
  nsSegGeom.rotateX(-Math.PI / 2);
  const nsUv = nsSegGeom.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < nsUv.count; i++) {
    nsUv.setY(i, nsUv.getY(i) * (segLen / 28));
  }
  const nsInst = new THREE.InstancedMesh(nsSegGeom, roadMat, ewCount);
  nsInst.receiveShadow = true;

  // Intersection squares
  const interGeom = new THREE.PlaneGeometry(roadW, roadW);
  interGeom.rotateX(-Math.PI / 2);
  const interCount = AVENUE_CENTERS.length * AVENUE_CENTERS.length;
  const interInst = new THREE.InstancedMesh(interGeom, interMat, interCount);
  interInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  let idxEW = 0;
  let idxNS = 0;
  let idxInt = 0;

  for (let i = 0; i < AVENUE_CENTERS.length; i++) {
    for (let j = 0; j < AVENUE_CENTERS.length; j++) {
      // Intersection at (AVENUE_CENTERS[i], AVENUE_CENTERS[j])
      dummy.position.set(AVENUE_CENTERS[i], 0.05, AVENUE_CENTERS[j]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      interInst.setMatrixAt(idxInt++, dummy.matrix);

      if (j < AVENUE_CENTERS.length - 1) {
        const mid = (AVENUE_CENTERS[j] + AVENUE_CENTERS[j + 1]) * 0.5;
        // E-W segment along X
        dummy.position.set(mid, 0.05, AVENUE_CENTERS[i]);
        dummy.updateMatrix();
        ewInst.setMatrixAt(idxEW++, dummy.matrix);

        // N-S segment along Z
        dummy.position.set(AVENUE_CENTERS[i], 0.05, mid);
        dummy.updateMatrix();
        nsInst.setMatrixAt(idxNS++, dummy.matrix);
      }
    }
  }
  ewInst.instanceMatrix.needsUpdate = true;
  nsInst.instanceMatrix.needsUpdate = true;
  interInst.instanceMatrix.needsUpdate = true;
  group.add(ewInst, nsInst, interInst);

  // Bridge side parapets across the river
  const parapetGeom = new THREE.BoxGeometry(0.8, 1.4, RIVER_Z_MAX - RIVER_Z_MIN + 8);
  const parapetMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.7 });
  const parapets = new THREE.InstancedMesh(parapetGeom, parapetMat, AVENUE_CENTERS.length * 2);
  let pIdx = 0;
  const riverMidZ = (RIVER_Z_MIN + RIVER_Z_MAX) * 0.5;
  for (const rx of AVENUE_CENTERS) {
    for (const side of [-1, 1]) {
      dummy.position.set(rx + side * (ROAD_HALF_W + 0.5), 0.7, riverMidZ);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      parapets.setMatrixAt(pIdx++, dummy.matrix);
    }
  }
  parapets.instanceMatrix.needsUpdate = true;
  group.add(parapets);

  onProgress?.(0.85);

  // 5. Stream & Instance Real GLB Skyscrapers, Malls & Neighborhood Buildings in small non-blocking batches
  const loader = new GLTFLoader();
  const allUrls = Array.from(
    new Set([
      ...DISTRICT_MODELS.skyscraper,
      ...DISTRICT_MODELS.mall,
      ...DISTRICT_MODELS.neighborhood,
    ])
  );

  // Group building placements by GLB template URL upfront
  const placementsByUrl = new Map<string, BuildingSpec[]>();
  for (const b of layout.buildings) {
    const pool = DISTRICT_MODELS[b.district];
    const url = pool[b.variant % pool.length];
    let list = placementsByUrl.get(url);
    if (!list) {
      list = [];
      placementsByUrl.set(url, list);
    }
    list.push(b);
  }

  const instMat = new THREE.Matrix4();
  const finalMat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const euler = new THREE.Euler();

  const streamBuildings = async () => {
    const batchSize = 2;
    for (let idx = 0; idx < allUrls.length; idx += batchSize) {
      const batch = allUrls.slice(idx, idx + batchSize);
      await Promise.all(
        batch.map(async (url) => {
          const list = placementsByUrl.get(url);
          if (!list || list.length === 0) return;
          try {
            const tpl = await loadBuildingTemplate(loader, url);
            const count = list.length;
            for (const part of tpl.parts) {
              const inst = new THREE.InstancedMesh(part.geometry, part.material, count);
              inst.castShadow = true;
              inst.receiveShadow = true;

              for (let i = 0; i < count; i++) {
                const b = list[i];
                const fitXZ = Math.min(b.w / tpl.sizeX, b.d / tpl.sizeZ);
                const sy =
                  b.district === 'skyscraper'
                    ? Math.max(fitXZ, b.h / tpl.sizeY)
                    : fitXZ * (0.95 + b.tint * 0.35);

                pos.set(b.x, 0, b.z);
                euler.set(0, b.rotY, 0);
                quat.setFromEuler(euler);
                scl.set(fitXZ, sy, fitXZ);
                instMat.compose(pos, quat, scl);
                finalMat.multiplyMatrices(instMat, part.localMatrix);
                inst.setMatrixAt(i, finalMat);
              }

              inst.instanceMatrix.needsUpdate = true;
              group.add(inst);
            }
          } catch (err) {
            console.warn(`Failed to load building model ${url}:`, err);
          }
        })
      );
      // Yield to main thread between batches to keep TBT low
      await new Promise((r) => setTimeout(r, 16));
    }
  };

  void streamBuildings();

  // 6. Instanced Streetlights
  if (layout.lamps.length > 0) {
    const lCount = layout.lamps.length;
    const poleGeom = new THREE.CylinderGeometry(0.14, 0.2, 6.4, 6);
    poleGeom.translate(0, 3.2, 0);
    const poleMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.6, metalness: 0.5 });
    const poles = new THREE.InstancedMesh(poleGeom, poleMat, lCount);

    const armGeom = new THREE.BoxGeometry(0.16, 0.14, 1.8);
    armGeom.translate(0, 6.3, 0.85);
    const arms = new THREE.InstancedMesh(armGeom, poleMat, lCount);

    const bulbGeom = new THREE.BoxGeometry(0.45, 0.18, 0.7);
    bulbGeom.translate(0, 6.18, 1.55);
    const bulbMat = new THREE.MeshBasicMaterial({ color: '#fde68a' });
    const bulbs = new THREE.InstancedMesh(bulbGeom, bulbMat, lCount);

    for (let i = 0; i < lCount; i++) {
      const t = layout.lamps[i];
      dummy.position.set(t.x, 0, t.z);
      dummy.rotation.set(0, t.rotY, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);
      arms.setMatrixAt(i, dummy.matrix);
      bulbs.setMatrixAt(i, dummy.matrix);
    }
    poles.instanceMatrix.needsUpdate = true;
    arms.instanceMatrix.needsUpdate = true;
    bulbs.instanceMatrix.needsUpdate = true;
    group.add(poles, arms, bulbs);
  }

  // 7. Instanced Trees
  if (layout.trees.length > 0) {
    const tCount = layout.trees.length;
    const trunkGeom = new THREE.CylinderGeometry(0.22, 0.36, 4.8, 6);
    trunkGeom.translate(0, 2.4, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b4f3a', roughness: 0.9 });
    const trunks = new THREE.InstancedMesh(trunkGeom, trunkMat, tCount);
    trunks.castShadow = true;

    const canopyGeom = new THREE.DodecahedronGeometry(2.4, 1);
    canopyGeom.scale(1.15, 0.82, 1.15);
    canopyGeom.translate(0, 5.5, 0);
    const canopyMat = new THREE.MeshStandardMaterial({ color: '#2d6a4f', roughness: 0.85, flatShading: true });
    const canopies = new THREE.InstancedMesh(canopyGeom, canopyMat, tCount);
    canopies.castShadow = true;
    canopies.receiveShadow = true;

    const cColor = new THREE.Color();
    for (let i = 0; i < tCount; i++) {
      const t = layout.trees[i];
      dummy.position.set(t.x, 0, t.z);
      dummy.rotation.set(0, t.rotY, 0);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      canopies.setMatrixAt(i, dummy.matrix);

      cColor.setHSL(0.36 + (i % 7) * 0.012, 0.45, 0.28 + (i % 5) * 0.03);
      canopies.setColorAt(i, cColor);
    }
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
    group.add(trunks, canopies);
  }

  onProgress?.(1.0);

  return {
    group,
    waterMesh,
    updateWater: (timeSec: number) => {
      waterMesh.position.y = -1.2 + Math.sin(timeSec * 1.4) * 0.1;
      waterNormal.offset.set(timeSec * 0.03, timeSec * 0.02);
    },
  };
}
