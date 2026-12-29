import { CityNav } from './CityNav';

export class Minimap {
  public readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly nav: CityNav;
  private readonly bgCanvas: HTMLCanvasElement;
  private readonly size = 148;

  constructor(nav: CityNav) {
    this.nav = nav;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.size;
    this.canvas.height = this.size;
    this.canvas.className = 'minimap-canvas';
    this.ctx = this.canvas.getContext('2d')!;

    // Pre-bake static Mumbai map texture once from CityNav grid
    this.bgCanvas = document.createElement('canvas');
    this.bgCanvas.width = nav.gridSize;
    this.bgCanvas.height = nav.gridSize;
    const bctx = this.bgCanvas.getContext('2d')!;
    const img = bctx.createImageData(nav.gridSize, nav.gridSize);
    const data = img.data;

    for (let i = 0; i < nav.cells.length; i++) {
      const c = nav.cells[i];
      const o = i * 4;
      if (c === 0) {
        // Water
        data[o] = 56;
        data[o + 1] = 189;
        data[o + 2] = 248;
        data[o + 3] = 130;
      } else if (c === 1) {
        // Open ground (transparent so minimap floats cleanly like Horizon Chase)
        data[o] = 0;
        data[o + 1] = 0;
        data[o + 2] = 0;
        data[o + 3] = 0;
      } else if (c === 2) {
        // Paved roads (crisp white/light-grey track lines)
        data[o] = 241;
        data[o + 1] = 245;
        data[o + 2] = 249;
        data[o + 3] = 230;
      } else {
        // Buildings (subtle dark blocks)
        data[o] = 15;
        data[o + 1] = 23;
        data[o + 2] = 42;
        data[o + 3] = 95;
      }
    }
    bctx.putImageData(img, 0, 0);
  }

  public render(
    playerX: number,
    playerZ: number,
    playerHeading: number,
    targetX: number,
    targetZ: number,
    hasPassenger: boolean
  ) {
    const ctx = this.ctx;
    const S = this.size;
    ctx.clearRect(0, 0, S, S);
    ctx.drawImage(this.bgCanvas, 0, 0, S, S);

    const wSpan = this.nav.worldMaxX - this.nav.worldMinX;
    const zSpan = this.nav.worldMaxZ - this.nav.worldMinZ;
    const px = ((playerX - this.nav.worldMinX) / wSpan) * S;
    const pz = ((playerZ - this.nav.worldMinZ) / zSpan) * S;
    const tx = ((targetX - this.nav.worldMinX) / wSpan) * S;
    const tz = ((targetZ - this.nav.worldMinZ) / zSpan) * S;

    // Guide line
    ctx.strokeStyle = hasPassenger ? 'rgba(255,190,11,0.75)' : 'rgba(34,197,94,0.75)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(px, pz);
    ctx.lineTo(tx, tz);
    ctx.stroke();
    ctx.setLineDash([]);

    // Target beacon dot
    ctx.fillStyle = hasPassenger ? '#ffbe0b' : '#22c55e';
    ctx.beginPath();
    ctx.arc(tx, tz, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0b1120';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Player chevron
    ctx.save();
    ctx.translate(px, pz);
    ctx.rotate(-playerHeading + Math.PI);
    ctx.fillStyle = '#38bdf8';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -6.5);
    ctx.lineTo(4.8, 5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-4.8, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
