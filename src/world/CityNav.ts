import { MumbaiNavData, SpawnPoint, Vec2 } from '../core/types';
import { generateProceduralCity } from './ProceduralCity';

export class CityNav {
  public readonly gridSize: number;
  public readonly worldMinX: number;
  public readonly worldMaxX: number;
  public readonly worldMinZ: number;
  public readonly worldMaxZ: number;
  public readonly playerSpawn: SpawnPoint;
  public readonly pickupPoints: Vec2[];
  public readonly homePoints: Vec2[];
  public readonly cells: Uint8Array;
  private readonly cellW: number;
  private readonly cellH: number;

  constructor(data: MumbaiNavData) {
    this.gridSize = data.gridSize;
    this.worldMinX = data.worldMinX;
    this.worldMaxX = data.worldMaxX;
    this.worldMinZ = data.worldMinZ;
    this.worldMaxZ = data.worldMaxZ;
    this.playerSpawn = data.playerSpawn;
    this.pickupPoints = data.pickupPoints;
    this.homePoints = data.homePoints;
    this.cellW = (this.worldMaxX - this.worldMinX) / this.gridSize;
    this.cellH = (this.worldMaxZ - this.worldMinZ) / this.gridSize;

    const bin = atob(data.cells);
    this.cells = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      this.cells[i] = bin.charCodeAt(i);
    }
  }

  public static async load(_url?: string): Promise<CityNav> {
    const layout = generateProceduralCity();
    return new CityNav(layout.navData);
  }

  public worldToCell(x: number, z: number): { gx: number; gz: number } {
    const gx = Math.floor((x - this.worldMinX) / this.cellW);
    const gz = Math.floor((z - this.worldMinZ) / this.cellH);
    return { gx, gz };
  }

  /** Returns 0 = water, 1 = open ground, 2 = paved road/bridge, >=3 = building/obstacle */
  public getCell(gx: number, gz: number): number {
    if (gx < 2 || gz < 2 || gx >= this.gridSize - 2 || gz >= this.gridSize - 2) {
      return 255; // world boundary wall
    }
    return this.cells[gz * this.gridSize + gx];
  }

  public isDrivableCell(cell: number): boolean {
    return cell === 1 || cell === 2;
  }

  public sampleWorld(x: number, z: number): number {
    const { gx, gz } = this.worldToCell(x, z);
    return this.getCell(gx, gz);
  }

  public isBlocked(x: number, z: number): boolean {
    return !this.isDrivableCell(this.sampleWorld(x, z));
  }

  public isWater(x: number, z: number): boolean {
    return this.sampleWorld(x, z) === 0;
  }

  /**
   * Computes a smooth push-out normal if the car circle (radius) overlaps a building/water/boundary.
   */
  public resolveCircleCollision(
    x: number,
    z: number,
    radius: number
  ): { hit: boolean; hitWater: boolean; nx: number; nz: number; push: number } {
    const sampleCount = 8;
    let sumX = 0;
    let sumZ = 0;
    let hitCount = 0;
    let hitWater = false;

    for (let i = 0; i < sampleCount; i++) {
      const ang = (i / sampleCount) * Math.PI * 2;
      const sx = x + Math.cos(ang) * radius;
      const sz = z + Math.sin(ang) * radius;
      const cell = this.sampleWorld(sx, sz);
      if (!this.isDrivableCell(cell)) {
        sumX -= Math.cos(ang);
        sumZ -= Math.sin(ang);
        hitCount++;
        if (cell === 0) hitWater = true;
      }
    }

    // Center fallback check
    if (hitCount === 0 && this.isBlocked(x, z)) {
      const { gx, gz } = this.worldToCell(x, z);
      for (let r = 1; r <= 6; r++) {
        for (let dz = -r; dz <= r; dz++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
            if (this.isDrivableCell(this.getCell(gx + dx, gz + dz))) {
              const tx = this.worldMinX + (gx + dx + 0.5) * this.cellW;
              const tz = this.worldMinZ + (gz + dz + 0.5) * this.cellH;
              const d = Math.hypot(tx - x, tz - z) || 1;
              return {
                hit: true,
                hitWater: this.sampleWorld(x, z) === 0,
                nx: (tx - x) / d,
                nz: (tz - z) / d,
                push: 1.8,
              };
            }
          }
        }
      }
      return { hit: true, hitWater: false, nx: 0, nz: 1, push: 0.5 };
    }

    if (hitCount === 0) {
      return { hit: false, hitWater: false, nx: 0, nz: 0, push: 0 };
    }

    const len = Math.hypot(sumX, sumZ);
    if (len < 1e-4) {
      return { hit: true, hitWater, nx: 0, nz: 1, push: 0.4 };
    }

    return {
      hit: true,
      hitWater,
      nx: sumX / len,
      nz: sumZ / len,
      push: Math.min(1.6, 0.35 + (hitCount / sampleCount) * 1.15),
    };
  }

  public findNearestSafeSpot(x: number, z: number): Vec2 {
    const { gx, gz } = this.worldToCell(x, z);
    if (this.isDrivableCell(this.getCell(gx, gz))) return { x, z };
    for (let r = 1; r <= 12; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          if (this.isDrivableCell(this.getCell(gx + dx, gz + dz))) {
            return {
              x: this.worldMinX + (gx + dx + 0.5) * this.cellW,
              z: this.worldMinZ + (gz + dz + 0.5) * this.cellH,
            };
          }
        }
      }
    }
    return { x: this.playerSpawn.x, z: this.playerSpawn.z };
  }
}
