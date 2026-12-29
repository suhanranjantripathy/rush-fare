import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';

export type CarModelId = 'lamborghini' | 'cadillac' | 'taxi';

export class CarMesh {
  public readonly root = new THREE.Group();
  public readonly body = new THREE.Group();
  public readonly gpsArrow = new THREE.Group();
  private readonly proceduralGroup = new THREE.Group();
  private readonly customModelGroup = new THREE.Group();
  private readonly modelCache = new Map<CarModelId, THREE.Object3D>();
  private currentModelId: CarModelId = 'taxi';
  private readonly wheels: THREE.Mesh[] = [];
  private readonly frontWheelPivots: THREE.Group[] = [];
  private readonly brakeLightMat: THREE.MeshStandardMaterial;
  private readonly flameLeft: THREE.Mesh;
  private readonly flameRight: THREE.Mesh;
  private readonly taxiSignMat: THREE.MeshStandardMaterial;

  constructor() {
    this.root.add(this.body);

    // Crisp ground contact shadow (always visible even when dynamic shadowMap is off on mobile)
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 9.4),
      new THREE.MeshBasicMaterial({
        color: '#060913',
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.03;
    this.root.add(shadowPlane);

    this.proceduralGroup.scale.setScalar(1.85);
    this.body.add(this.proceduralGroup);
    this.body.add(this.customModelGroup);

    // Classic Mumbai Kaali-Peeli inspired sports taxi palette
    const yellowMat = new THREE.MeshStandardMaterial({
      color: '#ffbe0b',
      roughness: 0.28,
      metalness: 0.55,
    });
    const blackMat = new THREE.MeshStandardMaterial({
      color: '#17191f',
      roughness: 0.35,
      metalness: 0.4,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#102030',
      roughness: 0.08,
      metalness: 0.85,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: '#cfd8e3',
      roughness: 0.2,
      metalness: 0.9,
    });
    const headLightMat = new THREE.MeshStandardMaterial({
      color: '#fff9e6',
      emissive: '#ffe9a8',
      emissiveIntensity: 2.2,
    });
    this.brakeLightMat = new THREE.MeshStandardMaterial({
      color: '#ff2a2a',
      emissive: '#ff1f1f',
      emissiveIntensity: 0.6,
    });
    this.taxiSignMat = new THREE.MeshStandardMaterial({
      color: '#4ade80',
      emissive: '#22c55e',
      emissiveIntensity: 1.8,
    });

    // Lower chassis (black kaali base)
    const lower = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.55, 4.4), blackMat);
    lower.position.y = 0.52;
    lower.castShadow = true;
    this.proceduralGroup.add(lower);

    // Upper body (yellow peeli stripe & hood/trunk)
    const upper = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.32, 4.1), yellowMat);
    upper.position.y = 0.9;
    upper.castShadow = true;
    this.proceduralGroup.add(upper);

    // Cabin
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.62, 2.05), blackMat);
    cabin.position.set(0, 1.32, -0.15);
    cabin.castShadow = true;
    this.proceduralGroup.add(cabin);

    // Yellow roof cap
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.14, 1.85), yellowMat);
    roof.position.set(0, 1.65, -0.15);
    this.proceduralGroup.add(roof);

    // Windshield & rear glass
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.44, 0.08), glassMat);
    windshield.position.set(0, 1.32, 0.88);
    windshield.rotation.x = -0.35;
    this.proceduralGroup.add(windshield);

    const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.42, 0.08), glassMat);
    rearGlass.position.set(0, 1.32, -1.16);
    rearGlass.rotation.x = 0.35;
    this.proceduralGroup.add(rearGlass);

    // Sporty rear spoiler
    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.09, 0.36), blackMat);
    wing.position.set(0, 1.35, -1.95);
    this.proceduralGroup.add(wing);
    const strutL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.35, 0.2), chromeMat);
    strutL.position.set(-0.65, 1.15, -1.92);
    const strutR = strutL.clone();
    strutR.position.x = 0.65;
    this.proceduralGroup.add(strutL, strutR);

    // Taxi roof sign
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.22, 0.3), this.taxiSignMat);
    sign.position.set(0, 1.82, 0.05);
    this.proceduralGroup.add(sign);

    // Headlights (front is +Z)
    const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.1), headLightMat);
    hlL.position.set(-0.68, 0.78, 2.18);
    const hlR = hlL.clone();
    hlR.position.x = 0.68;
    this.proceduralGroup.add(hlL, hlR);

    // Tail / brake lights (rear is -Z)
    const blL = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.18, 0.1), this.brakeLightMat);
    blL.position.set(-0.66, 0.82, -2.18);
    const blR = blL.clone();
    blR.position.x = 0.66;
    this.proceduralGroup.add(blL, blR);

    // Exhaust pipes + nitro flames
    const exhaustGeom = new THREE.CylinderGeometry(0.1, 0.1, 0.3, 8);
    exhaustGeom.rotateX(Math.PI / 2);
    const exL = new THREE.Mesh(exhaustGeom, chromeMat);
    exL.position.set(-0.55, 0.38, -2.25);
    const exR = exL.clone();
    exR.position.x = 0.55;
    this.proceduralGroup.add(exL, exR);

    const flameGeom = new THREE.ConeGeometry(0.18, 1.5, 8);
    flameGeom.rotateX(-Math.PI / 2);
    const flameMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.9,
    });
    this.flameLeft = new THREE.Mesh(flameGeom, flameMat);
    this.flameLeft.position.set(-0.55, 0.38, -3.05);
    this.flameLeft.visible = false;
    this.flameRight = new THREE.Mesh(flameGeom, flameMat);
    this.flameRight.position.set(0.55, 0.38, -3.05);
    this.flameRight.visible = false;
    this.body.add(this.flameLeft, this.flameRight);

    // Wheels
    const wheelGeom = new THREE.CylinderGeometry(0.42, 0.42, 0.36, 14);
    wheelGeom.rotateZ(Math.PI / 2);
    const tireMat = new THREE.MeshStandardMaterial({ color: '#14161b', roughness: 0.9 });
    const hubGeom = new THREE.CylinderGeometry(0.2, 0.2, 0.38, 10);
    hubGeom.rotateZ(Math.PI / 2);

    const positions: [number, number, number, boolean][] = [
      [-1.08, 0.42, 1.38, true],
      [1.08, 0.42, 1.38, true],
      [-1.08, 0.42, -1.32, false],
      [1.08, 0.42, -1.32, false],
    ];
    for (const [x, y, z, isFront] of positions) {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, z);
      const wheel = new THREE.Mesh(wheelGeom, tireMat);
      const hub = new THREE.Mesh(hubGeom, chromeMat);
      wheel.add(hub);
      pivot.add(wheel);
      this.wheels.push(wheel);
      if (isFront) this.frontWheelPivots.push(pivot);
      this.proceduralGroup.add(pivot);
    }

    // Floating 3D GPS arrow above car roof
    const arrowShaft = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.16, 1.15),
      new THREE.MeshStandardMaterial({
        color: '#22c55e',
        emissive: '#16a34a',
        emissiveIntensity: 1.5,
      })
    );
    const arrowHead = new THREE.Mesh(
      new THREE.ConeGeometry(0.55, 0.9, 4),
      new THREE.MeshStandardMaterial({
        color: '#4ade80',
        emissive: '#22c55e',
        emissiveIntensity: 1.8,
      })
    );
    arrowHead.rotation.x = Math.PI / 2;
    arrowHead.rotation.y = Math.PI / 4;
    arrowHead.position.z = 0.85;
    this.gpsArrow.add(arrowShaft, arrowHead);
    this.gpsArrow.position.set(0, 4.8, 0);
    this.root.add(this.gpsArrow);
  }

  public async setCarModel(id: CarModelId): Promise<void> {
    this.currentModelId = id;
    this.customModelGroup.clear();

    if (id === 'taxi') {
      this.proceduralGroup.visible = true;
      return;
    }

    let model = this.modelCache.get(id);
    if (!model) {
      if (id === 'lamborghini') {
        const loader = new GLTFLoader();
        const gltf = await loader.loadAsync('/models/cars/lamborghini_aventador.glb');
        model = this.normalizeCarModel(gltf.scene);
      } else {
        const loader = new FBXLoader();
        loader.setResourcePath('/models/cars/cadillac_ct5/');
        const fbx = await loader.loadAsync('/models/cars/cadillac_ct5/FINAL_MODEL_CT5.fbx');
        model = this.normalizeCarModel(fbx);
      }
      this.modelCache.set(id, model);
    }

    if (this.currentModelId === id) {
      this.proceduralGroup.visible = false;
      this.customModelGroup.add(model);
    }
  }

  private normalizeCarModel(raw: THREE.Object3D): THREE.Group {
    const wrapper = new THREE.Group();
    raw.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(raw);
    const size = box.getSize(new THREE.Vector3());

    // Ensure car length faces +Z (if wider along X than Z, rotate 90 deg)
    if (size.x > size.z * 1.1) {
      raw.rotation.y += Math.PI / 2;
      raw.updateMatrixWorld(true);
      box.setFromObject(raw);
      box.getSize(size);
    }

    const targetLength = 8.8;
    const scale = targetLength / Math.max(0.01, size.z);
    raw.scale.multiplyScalar(scale);
    raw.updateMatrixWorld(true);

    box.setFromObject(raw);
    const center = box.getCenter(new THREE.Vector3());
    raw.position.x -= center.x;
    raw.position.z -= center.z;
    raw.position.y -= box.min.y;

    raw.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });

    wrapper.add(raw);
    return wrapper;
  }

  public updateVisuals(params: {
    dt: number;
    speed: number;
    steerAngle: number;
    isBraking: boolean;
    isBoosting: boolean;
    isDrifting: boolean;
    hasPassenger: boolean;
    targetX: number;
    targetZ: number;
    carX: number;
    carZ: number;
    carHeading: number;
    timeSec: number;
  }) {
    const {
      dt,
      speed,
      steerAngle,
      isBraking,
      isBoosting,
      isDrifting,
      hasPassenger,
      targetX,
      targetZ,
      carX,
      carZ,
      carHeading,
      timeSec,
    } = params;

    // Spin wheels
    const wheelDelta = (speed * dt) / 0.42;
    for (const w of this.wheels) {
      w.rotation.x += wheelDelta;
    }
    for (const p of this.frontWheelPivots) {
      p.rotation.y = steerAngle * 0.5;
    }

    // Body roll & pitch for juicy arcade feel
    const targetRoll = -steerAngle * Math.min(1, Math.abs(speed) / 28) * (isDrifting ? 0.14 : 0.08);
    const targetPitch = isBoosting ? -0.055 : isBraking ? 0.06 : 0;
    this.body.rotation.z = THREE.MathUtils.lerp(this.body.rotation.z, targetRoll, Math.min(1, dt * 10));
    this.body.rotation.x = THREE.MathUtils.lerp(this.body.rotation.x, targetPitch, Math.min(1, dt * 10));

    // Brake lights
    this.brakeLightMat.emissiveIntensity = isBraking ? 3.5 : 0.5;

    // Nitro exhaust flames
    const showFlame = isBoosting;
    this.flameLeft.visible = showFlame;
    this.flameRight.visible = showFlame;
    if (showFlame) {
      const s = 0.8 + Math.random() * 0.6;
      this.flameLeft.scale.set(1, 1, s);
      this.flameRight.scale.set(1, 1, s);
    }

    // Roof taxi sign color: green = available/seeking, amber = carrying passenger
    if (hasPassenger) {
      this.taxiSignMat.color.set('#f59e0b');
      this.taxiSignMat.emissive.set('#f59e0b');
    } else {
      this.taxiSignMat.color.set('#4ade80');
      this.taxiSignMat.emissive.set('#22c55e');
    }

    // Point floating 3D GPS arrow toward active pickup or home
    const dx = targetX - carX;
    const dz = targetZ - carZ;
    const worldAngle = Math.atan2(dx, dz);
    this.gpsArrow.rotation.y = worldAngle - carHeading;
    this.gpsArrow.position.y = 4.8 + Math.sin(timeSec * 4.5) * 0.25;

    const arrowColor = hasPassenger ? 0xffbe0b : 0x22c55e;
    for (const child of this.gpsArrow.children) {
      const mat = (child as THREE.Mesh).material as THREE.MeshStandardMaterial;
      mat.color.setHex(arrowColor);
      mat.emissive.setHex(arrowColor);
    }
  }
}
