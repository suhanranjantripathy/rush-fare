import { MumbaiNavData, Vec2 } from '../core/types';

export const CITY_HALF_SIZE = 800;
export const GRID_SIZE = 256;
export const AVENUE_CENTERS = [-720, -480, -240, 0, 240, 480, 720];
export const ROAD_HALF_W = 12; // 24m wide 4-lane avenues
export const SIDEWALK_PAD = 6; // 6m sidewalk around blocks
export const RIVER_Z_MIN = 336;
export const RIVER_Z_MAX = 384;

export type BuildingDistrict = 'skyscraper' | 'mall' | 'neighborhood';

export interface BuildingSpec {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  rotY: number;
  district: BuildingDistrict;
  variant: number;
  tint: number; // 0..1
}

export interface TreeSpec {
  x: number;
  z: number;
  scale: number;
  rotY: number;
}

export interface LampSpec {
  x: number;
  z: number;
  rotY: number;
}

export interface CityLayout {
  navData: MumbaiNavData;
  buildings: BuildingSpec[];
  trees: TreeSpec[];
  lamps: LampSpec[];
  parks: { x: number; z: number; w: number; d: number }[];
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function generateProceduralCity(): CityLayout {
  const rand = seededRand(20261228);
  const cells = new Uint8Array(GRID_SIZE * GRID_SIZE);
  const worldMin = -CITY_HALF_SIZE;
  const worldSpan = CITY_HALF_SIZE * 2;
  const cellSize = worldSpan / GRID_SIZE;

  // 1. Base ground = 1 (open ground / sidewalk), river = 0
  for (let gz = 0; gz < GRID_SIZE; gz++) {
    const wz = worldMin + (gz + 0.5) * cellSize;
    const isRiver = wz >= RIVER_Z_MIN && wz <= RIVER_Z_MAX;
    for (let gx = 0; gx < GRID_SIZE; gx++) {
      cells[gz * GRID_SIZE + gx] = isRiver ? 0 : 1;
    }
  }

  // 2. Carve paved avenues & river bridges = 2
  for (let gz = 0; gz < GRID_SIZE; gz++) {
    const wz = worldMin + (gz + 0.5) * cellSize;
    const onEW = wz >= -732 && wz <= 732 && AVENUE_CENTERS.some((rz) => Math.abs(wz - rz) <= ROAD_HALF_W);
    for (let gx = 0; gx < GRID_SIZE; gx++) {
      const wx = worldMin + (gx + 0.5) * cellSize;
      const onNS = wx >= -732 && wx <= 732 && AVENUE_CENTERS.some((rx) => Math.abs(wx - rx) <= ROAD_HALF_W);
      if (onEW || onNS) {
        cells[gz * GRID_SIZE + gx] = 2;
      }
    }
  }

  const buildings: BuildingSpec[] = [];
  const trees: TreeSpec[] = [];
  const lamps: LampSpec[] = [];
  const parks: { x: number; z: number; w: number; d: number }[] = [];

  const markBoxInGrid = (cx: number, cz: number, w: number, d: number, val: number) => {
    const x0 = cx - w * 0.5;
    const x1 = cx + w * 0.5;
    const z0 = cz - d * 0.5;
    const z1 = cz + d * 0.5;
    const gx0 = Math.max(0, Math.floor((x0 - worldMin) / cellSize));
    const gx1 = Math.min(GRID_SIZE - 1, Math.floor((x1 - worldMin) / cellSize));
    const gz0 = Math.max(0, Math.floor((z0 - worldMin) / cellSize));
    const gz1 = Math.min(GRID_SIZE - 1, Math.floor((z1 - worldMin) / cellSize));
    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        if (cells[gz * GRID_SIZE + gx] !== 2) {
          cells[gz * GRID_SIZE + gx] = val;
        }
      }
    }
  };

  // 3. Populate the 6x6 city blocks between avenues
  const inset = ROAD_HALF_W + SIDEWALK_PAD; // 18m from avenue center
  for (let bz = 0; bz < AVENUE_CENTERS.length - 1; bz++) {
    for (let bx = 0; bx < AVENUE_CENTERS.length - 1; bx++) {
      const minX = AVENUE_CENTERS[bx] + inset;
      const maxX = AVENUE_CENTERS[bx + 1] - inset;
      const minZ = AVENUE_CENTERS[bz] + inset;
      const maxZ = AVENUE_CENTERS[bz + 1] - inset;
      const blockW = maxX - minX;
      const blockD = maxZ - minZ;
      const blockCx = (minX + maxX) * 0.5;
      const blockCz = (minZ + maxZ) * 0.5;

      // Central Park blocks (around (2,2) and (3,2))
      const isPark = (bx === 2 && bz === 2) || (bx === 4 && bz === 1);
      if (isPark) {
        parks.push({ x: blockCx, z: blockCz, w: blockW, d: blockD });
        for (let t = 0; t < 24; t++) {
          trees.push({
            x: minX + 10 + rand() * (blockW - 20),
            z: minZ + 10 + rand() * (blockD - 20),
            scale: 0.9 + rand() * 0.7,
            rotY: rand() * Math.PI * 2,
          });
        }
        continue;
      }

      // River-split block (bz === 4 spans z in [240..480], river is [336..384])
      const subZones: { x0: number; x1: number; z0: number; z1: number }[] = [];
      if (minZ < RIVER_Z_MIN && maxZ > RIVER_Z_MAX) {
        subZones.push({ x0: minX, x1: maxX, z0: minZ, z1: RIVER_Z_MIN - 10 });
        subZones.push({ x0: minX, x1: maxX, z0: RIVER_Z_MAX + 10, z1: maxZ });
      } else {
        subZones.push({ x0: minX, x1: maxX, z0: minZ, z1: maxZ });
      }

      // Downtown district near center has skyscrapers; mid-ring has malls/commercial; outer has neighborhoods
      const distCenter = Math.hypot(blockCx, blockCz);
      const district: BuildingDistrict =
        distCenter < 390 ? 'skyscraper' : distCenter < 560 && (bx + bz) % 2 === 0 ? 'mall' : 'neighborhood';

      for (const z of subZones) {
        const zw = z.x1 - z.x0;
        const zd = z.z1 - z.z0;
        if (zw < 40 || zd < 40) continue;

        // Malls use larger 2x2 footprints; skyscrapers & neighborhoods use 3x3
        const cols = district === 'mall' ? 2 : 3;
        const rows = zd > 120 ? (district === 'mall' ? 2 : 3) : 1;
        const cellW = zw / cols;
        const cellD = zd / rows;

        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const pad = district === 'mall' ? 7 + rand() * 4 : 5 + rand() * 4;
            const bw = Math.max(20, cellW - pad * 2);
            const bd = Math.max(20, cellD - pad * 2);
            const cx = z.x0 + (c + 0.5) * cellW;
            const cz = z.z0 + (r + 0.5) * cellD;

            const baseH =
              district === 'skyscraper'
                ? 36 + rand() * 42
                : district === 'mall'
                ? 16 + rand() * 14
                : 12 + rand() * 14;
            const h = Math.round(baseH);

            // Orient building toward nearest outer avenue
            let rotY = 0;
            if (r === 0) rotY = Math.PI;
            else if (r === rows - 1) rotY = 0;
            else if (c === 0) rotY = -Math.PI * 0.5;
            else if (c === cols - 1) rotY = Math.PI * 0.5;
            else rotY = Math.floor(rand() * 4) * (Math.PI * 0.5);

            buildings.push({
              x: cx,
              z: cz,
              w: bw,
              d: bd,
              h,
              rotY,
              district,
              variant: Math.floor(rand() * 1000),
              tint: rand(),
            });
            markBoxInGrid(cx, cz, bw, bd, Math.min(255, Math.max(3, 3 + Math.floor(h * 2))));
          }
        }
      }

      // Boulevard trees along sidewalk corners
      for (const [tx, tz] of [
        [minX - 2, minZ - 2],
        [maxX + 2, minZ - 2],
        [minX - 2, maxZ + 2],
        [maxX + 2, maxZ + 2],
      ]) {
        if (tz < RIVER_Z_MIN - 6 || tz > RIVER_Z_MAX + 6) {
          trees.push({ x: tx, z: tz, scale: 0.9 + rand() * 0.4, rotY: rand() * Math.PI * 2 });
        }
      }
    }
  }

  // 4. Streetlights along every avenue
  for (const rz of AVENUE_CENTERS) {
    for (let x = -700; x <= 700; x += 48) {
      if (AVENUE_CENTERS.some((rx) => Math.abs(x - rx) < 20)) continue;
      lamps.push({ x, z: rz - ROAD_HALF_W - 1.5, rotY: 0 });
      lamps.push({ x, z: rz + ROAD_HALF_W + 1.5, rotY: Math.PI });
    }
  }
  for (const rx of AVENUE_CENTERS) {
    for (let z = -700; z <= 700; z += 48) {
      if (AVENUE_CENTERS.some((rz) => Math.abs(z - rz) < 20)) continue;
      lamps.push({ x: rx - ROAD_HALF_W - 1.5, z, rotY: Math.PI * 0.5 });
      lamps.push({ x: rx + ROAD_HALF_W + 1.5, z, rotY: -Math.PI * 0.5 });
    }
  }

  // 5. Road-snapped pickup & home points (away from intersections & river)
  const roadPts: Vec2[] = [];
  for (const rz of AVENUE_CENTERS) {
    for (let x = -660; x <= 660; x += 80) {
      if (!AVENUE_CENTERS.some((rx) => Math.abs(x - rx) < 26)) {
        roadPts.push({ x, z: rz });
      }
    }
  }
  for (const rx of AVENUE_CENTERS) {
    for (let z = -660; z <= 660; z += 80) {
      if (z >= RIVER_Z_MIN - 15 && z <= RIVER_Z_MAX + 15) continue;
      if (!AVENUE_CENTERS.some((rz) => Math.abs(z - rz) < 26)) {
        roadPts.push({ x: rx, z });
      }
    }
  }

  const pickupPoints = roadPts.filter((_, i) => i % 2 === 0).slice(0, 48);
  const homePoints = roadPts.filter((_, i) => i % 2 === 1).slice(0, 48);

  // Encode cells to base64 for MumbaiNavData compatibility
  let bin = '';
  for (let i = 0; i < cells.length; i++) {
    bin += String.fromCharCode(cells[i]);
  }

  const navData: MumbaiNavData = {
    gridSize: GRID_SIZE,
    worldMinX: -CITY_HALF_SIZE,
    worldMaxX: CITY_HALF_SIZE,
    worldMinZ: -CITY_HALF_SIZE,
    worldMaxZ: CITY_HALF_SIZE,
    groundY: 0,
    playerSpawn: { x: 0, z: -120, heading: 0 },
    pickupPoints,
    homePoints,
    cells: btoa(bin),
  };

  return { navData, buildings, trees, lamps, parks };
}
