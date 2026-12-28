import { ControlState } from '../core/types';
import { CityNav } from '../world/CityNav';

export interface VehicleStepResult {
  crashed: boolean;
  crashIntensity: number;
  speedKmh: number;
  isDrifting: boolean;
  isBoosting: boolean;
}

export class VehiclePhysics {
  public x = 0;
  public z = 0;
  public vx = 0;
  public vz = 0;
  public heading = 0; // radians, 0 = +Z
  public speed = 0;
  public steerAngle = 0;
  public nitro = 60; // 0..100
  public isDrifting = false;
  public isBoosting = false;

  private readonly radius = 2.05;
  private readonly maxSpeed = 48;       // ~173 km/h arcade feel
  private readonly maxBoostSpeed = 68;  // ~245 km/h with nitro
  private readonly accel = 36;
  private readonly boostAccel = 56;
  private readonly brakeDecel = 52;
  private readonly reverseMax = 18;
  private readonly turnRate = 2.55;

  public reset(x: number, z: number, heading: number) {
    this.x = x;
    this.z = z;
    this.vx = 0;
    this.vz = 0;
    this.heading = heading;
    this.speed = 0;
    this.steerAngle = 0;
    this.isDrifting = false;
    this.isBoosting = false;
  }

  public step(dt: number, input: ControlState, nav: CityNav): VehicleStepResult {
    const fwdX = Math.sin(this.heading);
    const fwdZ = Math.cos(this.heading);
    const rightX = Math.cos(this.heading);
    const rightZ = -Math.sin(this.heading);

    // Smooth steering input
    const targetSteer = input.steer;
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * 11);

    // Forward & lateral velocity components
    let forwardVel = this.vx * fwdX + this.vz * fwdZ;
    let lateralVel = this.vx * rightX + this.vz * rightZ;

    // Nitro logic
    const wantsBoost = input.nitro && input.throttle > 0.1 && this.nitro > 4;
    this.isBoosting = wantsBoost;
    if (wantsBoost) {
      this.nitro = Math.max(0, this.nitro - dt * 34);
    } else {
      // Gentle passive trickle recharge
      this.nitro = Math.min(100, this.nitro + dt * 3.2);
    }

    // Drift state
    this.isDrifting = input.drift && Math.abs(forwardVel) > 12 && Math.abs(this.steerAngle) > 0.15;
    if (this.isDrifting) {
      this.nitro = Math.min(100, this.nitro + dt * 20);
    }

    // Longitudinal acceleration
    const topSpeed = this.isBoosting ? this.maxBoostSpeed : this.maxSpeed;
    if (input.throttle > 0) {
      const a = this.isBoosting ? this.boostAccel : this.accel;
      forwardVel += a * input.throttle * dt;
    } else if (input.brake > 0) {
      if (forwardVel > 2) {
        forwardVel -= this.brakeDecel * input.brake * dt;
      } else {
        forwardVel -= this.accel * 0.65 * input.brake * dt;
      }
    } else {
      // Rolling drag
      forwardVel *= Math.pow(0.28, dt);
    }

    // Speed clamp
    if (forwardVel > topSpeed) forwardVel += (topSpeed - forwardVel) * Math.min(1, dt * 5);
    if (forwardVel < -this.reverseMax) forwardVel = -this.reverseMax;

    // Turning rate scales smoothly with speed & reverses when backing up
    const speedFactor = Math.min(1, Math.abs(forwardVel) / 14);
    const reverseSign = forwardVel >= -0.5 ? 1 : -1;
    const driftTurnBoost = this.isDrifting ? 1.48 : 1.0;
    // Notice screen left (-1) turns counter-clockwise (+heading in right-handed Y-up where fwd = (sin h, cos h))
    this.heading += -this.steerAngle * this.turnRate * driftTurnBoost * speedFactor * reverseSign * dt;

    // Lateral grip (slippy while drifting, tight otherwise)
    const lateralGrip = this.isDrifting ? 1.85 : 9.2;
    lateralVel *= Math.exp(-lateralGrip * dt);

    // Reconstruct world velocity using updated heading
    const nFwdX = Math.sin(this.heading);
    const nFwdZ = Math.cos(this.heading);
    const nRightX = Math.cos(this.heading);
    const nRightZ = -Math.sin(this.heading);

    this.vx = nFwdX * forwardVel + nRightX * lateralVel;
    this.vz = nFwdZ * forwardVel + nRightZ * lateralVel;

    // Integrate position
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // Resolve collisions against Mumbai buildings & Mithi river
    let crashed = false;
    let crashIntensity = 0;
    const col = nav.resolveCircleCollision(this.x, this.z, this.radius);
    if (col.hit) {
      this.x += col.nx * col.push;
      this.z += col.nz * col.push;

      const vn = this.vx * col.nx + this.vz * col.nz;
      if (vn < 0) {
        const impact = Math.abs(vn);
        // Remove inward velocity & add light bounce so car slides cleanly along walls
        const bounce = col.hitWater ? 0.5 : 0.28;
        this.vx -= (1 + bounce) * vn * col.nx;
        this.vz -= (1 + bounce) * vn * col.nz;
        // Mild friction loss on scrape
        this.vx *= 0.86;
        this.vz *= 0.86;

        if (impact > 11) {
          crashed = true;
          crashIntensity = Math.min(1, (impact - 10) / 30);
        }
      }
    }

    this.speed = this.vx * nFwdX + this.vz * nFwdZ;

    return {
      crashed,
      crashIntensity,
      speedKmh: Math.round(Math.abs(this.speed) * 3.6),
      isDrifting: this.isDrifting,
      isBoosting: this.isBoosting,
    };
  }
}
