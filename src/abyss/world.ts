import * as THREE from "three";
import { makePoints } from "./sonar";

export const D2W = 0.2;
export const START_DEPTH = 42;
export const WRECK_DEPTH = 180;
export const HYDRO_DEPTH = 640;
export const FLOOR_DEPTH = 1100;

export function yOf(depth: number): number {
  return -depth * D2W;
}

export type HydroRig = {
  head: THREE.Group;
  home: THREE.Quaternion;
  homeTarget: THREE.Vector3;
};

export type World = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  spot: THREE.SpotLight;
  cable: THREE.Group;
  loose: THREE.Group;
  hydros: HydroRig[];
  lurker: THREE.Group;
  creature: THREE.Group;
  sediment: THREE.Points;
  snow: THREE.Points;
  floorBase: number;
  low: boolean;
  dispose: () => void;
};

export function isLowTier(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const memory = nav.deviceMemory ?? 8;
  const cores = navigator.hardwareConcurrency ?? 8;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  return coarse || memory <= 4 || cores <= 4;
}

export function buildWorld(sonarMat: THREE.Material, pointScale: number): World {
  const low = isLowTier();
  const rand = mulberry32(11);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#04181e");
  scene.fog = new THREE.FogExp2("#04181e", low ? 0.055 : 0.046);

  const camera = new THREE.PerspectiveCamera(48, 1, 0.06, 360);
  camera.up.set(0, 0, -1);

  const hemi = new THREE.HemisphereLight("#1c424c", "#03080a", 0.55);
  scene.add(hemi);

  const spotTarget = new THREE.Object3D();
  scene.add(spotTarget);
  const spot = new THREE.SpotLight("#d7e7ec", 140, 42, 0.62, 0.55, 1.05);
  spot.target = spotTarget;
  camera.add(spot);
  spot.position.set(0.05, -0.08, -0.2);
  scene.add(camera);

  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const metal = track(
    new THREE.MeshStandardMaterial({
      color: "#8d979b",
      metalness: 0.86,
      roughness: 0.32,
    }),
  );
  const hullMat = track(
    new THREE.MeshStandardMaterial({
      color: "#455055",
      metalness: 0.62,
      roughness: 0.48,
    }),
  );
  const rust = track(
    new THREE.MeshStandardMaterial({
      color: "#3d342e",
      metalness: 0.38,
      roughness: 0.74,
    }),
  );
  const dark = track(
    new THREE.MeshStandardMaterial({
      color: "#101618",
      metalness: 0.2,
      roughness: 0.9,
    }),
  );
  const rockMat = track(
    new THREE.MeshStandardMaterial({
      color: "#1a2426",
      metalness: 0.08,
      roughness: 0.94,
    }),
  );
  const glass = track(
    new THREE.MeshStandardMaterial({
      color: "#163038",
      metalness: 0.05,
      roughness: 0.08,
      transparent: true,
      opacity: 0.22,
    }),
  );
  const skinMat = track(
    new THREE.MeshStandardMaterial({
      color: "#24302c",
      metalness: 0.12,
      roughness: 0.96,
    }),
  );
  const ribMat = track(
    new THREE.MeshStandardMaterial({
      color: "#3a474a",
      metalness: 0.22,
      roughness: 0.78,
    }),
  );
  const lurkMat = track(
    new THREE.MeshStandardMaterial({
      color: "#070d10",
      emissive: "#0c181c",
      emissiveIntensity: 0.35,
      metalness: 0.05,
      roughness: 1,
    }),
  );

  const staticPts: number[] = [];

  const cable = buildCable(scene, metal, track);
  sprinkleLine(staticPts, new THREE.Vector3(0, 2, 0), new THREE.Vector3(0, yOf(280), 0), low ? 180 : 420);

  const wreckPts: number[] = [];
  const { ship, loose } = buildWreck(hullMat, rust, dark, glass, metal, rand, wreckPts, low);
  ship.position.set(5.8, yOf(152), -2.2);
  ship.scale.set(2.5, 1, 1);
  ship.rotation.z = Math.PI / 2 + 0.04;
  scene.add(ship);
  ship.updateWorldMatrix(true, true);
  const bake = new THREE.Vector3();
  for (let i = 0; i < wreckPts.length; i += 3) {
    bake.set(wreckPts[i] ?? 0, wreckPts[i + 1] ?? 0, wreckPts[i + 2] ?? 0).applyMatrix4(ship.matrixWorld);
    staticPts.push(bake.x, bake.y, bake.z);
  }

  buildWalls(scene, rockMat, track, staticPts, low, rand);
  buildFarArc(scene, ribMat, track, staticPts, low);

  const ledge = buildLedge(rockMat, track, rand);
  ledge.position.set(0.2, yOf(HYDRO_DEPTH) - 2.35, -6.6);
  scene.add(ledge);

  const hydros = buildHydros(scene, metal, dark, sonarMat, ledge, low);
  const lurker = buildLurker(scene, lurkMat, sonarMat, low);
  const creature = new THREE.Group();
  const floorBase = yOf(FLOOR_DEPTH) - 2.15;
  creature.position.y = floorBase;
  scene.add(creature);
  buildFloor(creature, skinMat, ribMat, track, sonarMat, low, rand);

  const sediment = buildSediment(creature, low);
  const snow = buildSnow(scene, low ? 380 : 1100, pointScale);

  if (staticPts.length > 0) {
    const cloud = makePoints(staticPts, sonarMat);
    scene.add(cloud);
  }

  const housing = track(
    new THREE.MeshStandardMaterial({
      color: "#141a1c",
      metalness: 0.35,
      roughness: 0.78,
    }),
  );
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 0.16, 8), housing);
  lamp.rotation.x = Math.PI / 2;
  lamp.position.set(0.72, -0.52, -0.7);
  camera.add(lamp);
  const strut = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.012, 0.012), housing);
  strut.position.set(0.42, -0.46, -0.48);
  camera.add(strut);

  return {
    scene,
    camera,
    spot,
    cable,
    loose,
    hydros,
    lurker,
    creature,
    sediment,
    snow,
    floorBase,
    low,
    dispose() {
      const geos = new Set<THREE.BufferGeometry>();
      const mats = new Set<THREE.Material>();
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry && !geos.has(mesh.geometry)) {
          geos.add(mesh.geometry);
          mesh.geometry.dispose();
        }
        const material = mesh.material;
        const list = Array.isArray(material) ? material : material ? [material] : [];
        for (const item of list) {
          if (item !== sonarMat) mats.add(item);
        }
      });
      for (const item of mats) item.dispose();
    },
  };
}

function buildCable(
  scene: THREE.Scene,
  _metal: THREE.Material,
  track: <T extends { dispose: () => void }>(item: T) => T,
): THREE.Group {
  const group = new THREE.Group();
  const cableMat = track(
    new THREE.MeshStandardMaterial({
      color: "#667074",
      metalness: 0.42,
      roughness: 0.58,
    }),
  );
  const geo = track(new THREE.CylinderGeometry(0.045, 0.045, 520, 8, 40));
  const mesh = new THREE.Mesh(geo, cableMat);
  mesh.position.y = -250;
  group.add(mesh);
  const strand = new THREE.Mesh(track(new THREE.CylinderGeometry(0.014, 0.014, 520, 5, 20)), cableMat);
  strand.position.set(0.06, -250, 0.03);
  group.add(strand);
  scene.add(group);
  return group;
}

function buildWreck(
  hullMat: THREE.Material,
  rust: THREE.Material,
  dark: THREE.Material,
  glass: THREE.Material,
  metal: THREE.Material,
  rand: () => number,
  pts: number[],
  low: boolean,
): { ship: THREE.Group; loose: THREE.Group } {
  const ship = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.35, 9.2, 18, 1), hullMat);
  hull.rotation.z = Math.PI / 2;
  ship.add(hull);
  scatterCylinder(pts, ship, 9.2, 1.3, 1.15, low ? 1400 : 3200, rand);

  const bow = new THREE.Mesh(new THREE.ConeGeometry(1.25, 2.4, 16), hullMat);
  bow.rotation.z = -Math.PI / 2;
  bow.position.x = 5.7;
  ship.add(bow);
  scatterCone(pts, ship, bow.position, 1.25, 2.4, low ? 180 : 420, rand);

  const stern = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 0.7, 1.5, 14), rust);
  stern.rotation.z = Math.PI / 2;
  stern.position.x = -5.2;
  ship.add(stern);

  const keel = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.18, 0.16), rust);
  keel.position.y = -1.35;
  ship.add(keel);
  sprinkleLine(
    pts,
    new THREE.Vector3(-3.6, -1.35, 0),
    new THREE.Vector3(3.6, -1.35, 0),
    80,
  );

  const deck = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.16, 2.1), hullMat);
  deck.position.y = 1.28;
  ship.add(deck);

  const house = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.15, 1.7), hullMat);
  house.position.set(-1.4, 1.95, 0);
  ship.add(house);
  scatterBox(pts, ship, house.position, new THREE.Vector3(2.8, 1.15, 1.7), low ? 220 : 520, rand);

  const bridge = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.95, 1.9), hullMat);
  bridge.position.set(-3.15, 2.15, 0);
  ship.add(bridge);
  scatterBox(pts, ship, bridge.position, new THREE.Vector3(1.8, 0.95, 1.9), low ? 180 : 380, rand);

  for (let i = 0; i < 4; i++) {
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.32), i === 2 ? dark : glass);
    pane.position.set(-3.15 + (i - 1.5) * 0.38, 2.2, 0.96);
    ship.add(pane);
  }
  const shard = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.12), glass);
  shard.position.set(-2.55, 1.92, 1.02);
  shard.rotation.z = -0.6;
  ship.add(shard);

  const loose = new THREE.Group();
  loose.position.set(-3.05, 2.15, 0.55);
  const segGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.28, 5);
  let y = 0;
  for (let i = 0; i < 7; i++) {
    const seg = new THREE.Mesh(segGeo, metal);
    seg.position.y = y;
    seg.rotation.z = (i - 3) * 0.18;
    loose.add(seg);
    y -= 0.24;
  }
  ship.add(loose);

  const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 1.1, 10), rust);
  funnel.position.set(-0.4, 2.7, 0);
  ship.add(funnel);
  sprinkleLine(pts, new THREE.Vector3(-0.4, 2.2, 0), new THREE.Vector3(-0.4, 3.3, 0), 40);

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 3.4, 8), metal);
  mast.position.set(1.3, 3.15, 0);
  ship.add(mast);
  sprinkleLine(pts, new THREE.Vector3(1.3, 1.5, 0), new THREE.Vector3(1.3, 4.8, 0), 90);
  for (const z of [-0.7, 0.7]) {
    const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.5, 5), metal);
    yard.rotation.x = Math.PI / 2;
    yard.position.set(1.3, 3.6, 0);
    yard.position.y = z > 0 ? 3.7 : 2.9;
    yard.scale.y = 1;
    yard.rotation.z = Math.PI / 2;
    ship.add(yard);
  }
  sprinkleLine(pts, new THREE.Vector3(0.5, 3.7, 0), new THREE.Vector3(2.1, 3.7, 0), 40);
  sprinkleLine(pts, new THREE.Vector3(0.6, 2.9, 0), new THREE.Vector3(2.0, 2.9, 0), 30);

  const rudder = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, 0.45), rust);
  rudder.position.set(-5.7, -0.4, 0);
  ship.add(rudder);

  addRail(ship, metal, pts, 3.4, 1.4, 0.95);
  addRail(ship, metal, pts, 3.4, 1.4, -0.95);

  for (let i = 0; i < 8; i++) {
    const port = new THREE.Mesh(new THREE.CircleGeometry(0.09, 8), dark);
    port.position.set(-3.2 + i * 0.85, 0.35, 1.28);
    ship.add(port);
  }

  return { ship, loose };
}

function addRail(ship: THREE.Group, metal: THREE.Material, pts: number[], length: number, y: number, z: number) {
  const geo = new THREE.CylinderGeometry(0.02, 0.02, 0.32, 4);
  const posts = new THREE.InstancedMesh(geo, metal, 10);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 10; i++) {
    dummy.position.set(-length + (i / 9) * length * 2, y + 0.16, z);
    dummy.updateMatrix();
    posts.setMatrixAt(i, dummy.matrix);
    pts.push(dummy.position.x, dummy.position.y + 0.2, dummy.position.z);
  }
  posts.instanceMatrix.needsUpdate = true;
  ship.add(posts);
  sprinkleLine(pts, new THREE.Vector3(-length, y + 0.32, z), new THREE.Vector3(length, y + 0.32, z), 36);
}

function buildWalls(
  scene: THREE.Scene,
  rockMat: THREE.Material,
  track: <T extends { dispose: () => void }>(item: T) => T,
  pts: number[],
  low: boolean,
  rand: () => number,
) {
  const specs = [
    { x: -18, rot: Math.PI / 2, y: yOf(230), z: -4 },
    { x: 20, rot: -Math.PI / 2, y: yOf(250), z: -6 },
  ];
  for (const spec of specs) {
    const geo = track(displacedPlane(24, 64, low ? 10 : 18, low ? 16 : 28, rand));
    const mesh = new THREE.Mesh(geo, rockMat);
    mesh.position.set(spec.x, spec.y, spec.z);
    mesh.rotation.y = spec.rot;
    scene.add(mesh);
    sampleGeometry(pts, geo, mesh, low ? 500 : 1300, rand);
  }
}

function buildFarArc(
  scene: THREE.Scene,
  ribMat: THREE.Material,
  track: <T extends { dispose: () => void }>(item: T) => T,
  pts: number[],
  low: boolean,
) {
  const geo = track(new THREE.TorusGeometry(16, 0.45, 6, 40, Math.PI * 0.72));
  const arc = new THREE.Mesh(geo, ribMat);
  arc.position.set(2, yOf(250), -8);
  arc.rotation.z = Math.PI * 0.15;
  arc.rotation.y = 0.4;
  scene.add(arc);
  const rand = mulberry32(3);
  sampleGeometry(pts, geo, arc, low ? 280 : 700, rand);
}

function buildLedge(
  rockMat: THREE.Material,
  track: <T extends { dispose: () => void }>(item: T) => T,
  rand: () => number,
) {
  const group = new THREE.Group();
  const slab = new THREE.Mesh(track(new THREE.BoxGeometry(16, 0.6, 9)), rockMat);
  group.add(slab);
  for (let i = 0; i < 5; i++) {
    const rock = new THREE.Mesh(track(new THREE.IcosahedronGeometry(0.22 + rand() * 0.28, 0)), rockMat);
    rock.position.set((rand() - 0.5) * 10, 0.28, -1.6 - rand() * 2.2);
    rock.scale.y = 0.55 + rand() * 0.4;
    group.add(rock);
  }
  return group;
}

function buildHydros(
  scene: THREE.Scene,
  metal: THREE.Material,
  dark: THREE.Material,
  sonarMat: THREE.Material,
  ledge: THREE.Group,
  low: boolean,
): HydroRig[] {
  const spots = [
    { x: -3.6, z: 0.5, tx: -16, ty: 5, tz: -4 },
    { x: 0.15, z: 1.35, tx: 9, ty: -3, tz: 12 },
    { x: 3.7, z: 0.35, tx: 3, ty: 9, tz: 14 },
  ];
  const rigs: HydroRig[] = [];
  for (const spot of spots) {
    const root = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.85, 5), metal);
      const a = (i / 3) * Math.PI * 2;
      leg.position.set(Math.cos(a) * 0.22, 0.38, Math.sin(a) * 0.22);
      leg.rotation.z = Math.cos(a) * 0.45;
      leg.rotation.x = -Math.sin(a) * 0.45;
      root.add(leg);
    }
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.42, 10), dark);
    body.position.y = 0.82;
    root.add(body);
    const head = new THREE.Group();
    head.position.y = 1.12;
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.52, 10), metal);
    horn.rotation.x = Math.PI / 2;
    horn.position.z = 0.22;
    head.add(horn);
    const dish = new THREE.Mesh(new THREE.CircleGeometry(0.2, 12), dark);
    head.add(dish);
    root.add(head);
    root.position.set(spot.x, 0.3, spot.z);
    ledge.add(root);

    const local: number[] = [];
    const rand = mulberry32(20 + rigs.length);
    for (let i = 0; i < (low ? 70 : 140); i++) {
      const t = rand();
      const ang = rand() * Math.PI * 2;
      const r = 0.14 * (1 - t);
      local.push(Math.cos(ang) * r, Math.sin(ang) * r, 0.05 + t * 0.5);
    }
    head.add(makePoints(local, sonarMat));

    const homeTarget = new THREE.Vector3(spot.tx, yOf(HYDRO_DEPTH) + spot.ty, spot.tz);
    ledge.updateWorldMatrix(true, true);
    head.lookAt(homeTarget);
    const home = head.quaternion.clone();
    rigs.push({ head, home, homeTarget });
  }
  return rigs;
}

function buildLurker(scene: THREE.Scene, mat: THREE.Material, sonarMat: THREE.Material, low: boolean): THREE.Group {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), mat);
  body.scale.set(6.5, 3.2, 4.4);
  group.add(body);
  const fin = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), mat);
  fin.scale.set(2.2, 0.35, 1.4);
  fin.position.set(-1.5, 0.2, 0.4);
  group.add(fin);
  const pts: number[] = [];
  const rand = mulberry32(99);
  for (let i = 0; i < (low ? 220 : 520); i++) {
    const n = randomOnSphere(rand);
    pts.push(n.x * 6.2, n.y * 2.8, n.z * 4.1);
  }
  group.add(makePoints(pts, sonarMat));
  group.position.set(14, yOf(720), 8);
  scene.add(group);
  return group;
}

function buildFloor(
  creature: THREE.Group,
  skinMat: THREE.Material,
  ribMat: THREE.Material,
  track: <T extends { dispose: () => void }>(item: T) => T,
  sonarMat: THREE.Material,
  low: boolean,
  rand: () => number,
) {
  const seg = low ? 28 : 48;
  const geo = track(new THREE.PlaneGeometry(34, 34, seg, seg));
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  if (!pos) return;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, basalt(x, z));
  }
  geo.computeVertexNormals();
  const skin = new THREE.Mesh(geo, skinMat);
  creature.add(skin);

  const skinPts: number[] = [];
  const count = low ? 900 : 2200;
  for (let i = 0; i < count; i++) {
    const x = (rand() - 0.5) * 32;
    const z = (rand() - 0.5) * 32;
    skinPts.push(x, basalt(x, z) + 0.02, z);
  }
  creature.add(makePoints(skinPts, sonarMat));

  const radii = [9, 16, 28, 46, 72];
  radii.forEach((radius, index) => {
    const ribGeo = track(new THREE.TorusGeometry(radius, 0.55 + index * 0.14, 8, low ? 40 : 72, Math.PI));
    ribGeo.translate(0, 0.15, 0);
    const rib = new THREE.Mesh(ribGeo, ribMat);
    rib.position.set(0, 0.02, -1.4 - index * 5.2);
    creature.add(rib);
    const local: number[] = [];
    sampleLocal(local, ribGeo, low ? 200 : 460, rand);
    rib.add(makePoints(local, sonarMat));
  });
}

function buildSediment(creature: THREE.Group, low: boolean): THREE.Points {
  const count = low ? 180 : 420;
  const positions = new Float32Array(count * 3);
  const rand = mulberry32(5);
  for (let i = 0; i < count; i++) {
    const x = (rand() - 0.5) * 28;
    const z = (rand() - 0.5) * 28;
    positions[i * 3] = x;
    positions[i * 3 + 1] = basalt(x, z) + 0.05;
    positions[i * 3 + 2] = z;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: "#c8bfa4",
    size: 0.08,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const points = new THREE.Points(geo, mat);
  creature.add(points);
  return points;
}

function buildSnow(scene: THREE.Scene, count: number, pointScale: number): THREE.Points {
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 10;
    positions[i * 3 + 1] = (Math.random() - 0.5) * 16;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 10;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: { uSize: { value: pointScale * 1.15 } },
    vertexShader: `
      uniform float uSize;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uSize * clamp(36.0 / max(0.3, -mv.z), 0.3, 3.4);
      }
    `,
    fragmentShader: `
      void main() {
        vec2 p = gl_PointCoord - vec2(0.5);
        float d = length(p);
        if (d > 0.5) discard;
        float a = smoothstep(0.5, 0.05, d) * 0.55;
        gl_FragColor = vec4(vec3(0.78, 0.88, 0.9) * a, a);
      }
    `,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);
  return points;
}

export function basalt(x: number, z: number): number {
  return (
    Math.sin(x * 0.22) * Math.cos(z * 0.17) * 0.95 +
    Math.sin(x * 0.48 + z * 0.36) * 0.42 +
    Math.sin(x * 1.15 - z * 0.72) * 0.16
  );
}

function displacedPlane(width: number, height: number, segX: number, segY: number, rand: () => number): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(width, height, segX, segY);
  const pos = geo.attributes.position;
  if (!pos) return geo;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const n = Math.sin(x * 0.45) * 0.35 + Math.sin(y * 0.22 + x * 0.15) * 0.28 + (rand() - 0.5) * 0.08;
    pos.setZ(i, n);
  }
  geo.computeVertexNormals();
  return geo;
}

function sampleLocal(out: number[], geo: THREE.BufferGeometry, count: number, rand: () => number) {
  const pos = geo.attributes.position;
  if (!pos) return;
  for (let i = 0; i < count; i++) {
    const idx = Math.floor(rand() * pos.count);
    out.push(pos.getX(idx), pos.getY(idx), pos.getZ(idx));
  }
}

function sampleGeometry(out: number[], geo: THREE.BufferGeometry, mesh: THREE.Object3D, count: number, rand: () => number) {
  const pos = geo.attributes.position;
  if (!pos) return;
  mesh.updateWorldMatrix(true, false);
  const v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const idx = Math.floor(rand() * pos.count);
    v.fromBufferAttribute(pos, idx);
    v.applyMatrix4(mesh.matrixWorld);
    out.push(v.x, v.y, v.z);
  }
}

function scatterCylinder(
  out: number[],
  _root: THREE.Object3D,
  length: number,
  radius: number,
  radiusZ: number,
  count: number,
  rand: () => number,
  offset = new THREE.Vector3(),
) {
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2;
    const x = (rand() - 0.5) * length + offset.x;
    out.push(x, Math.cos(a) * radius + offset.y, Math.sin(a) * radiusZ + offset.z);
  }
}

function scatterCone(
  out: number[],
  _root: THREE.Object3D,
  origin: THREE.Vector3,
  radius: number,
  length: number,
  count: number,
  rand: () => number,
) {
  for (let i = 0; i < count; i++) {
    const t = rand();
    const a = rand() * Math.PI * 2;
    const r = radius * (1 - t);
    out.push(origin.x - length / 2 + t * length, origin.y + Math.cos(a) * r, origin.z + Math.sin(a) * r);
  }
}

function scatterBox(
  out: number[],
  _root: THREE.Object3D,
  origin: THREE.Vector3,
  size: THREE.Vector3,
  count: number,
  rand: () => number,
) {
  for (let i = 0; i < count; i++) {
    const face = Math.floor(rand() * 6);
    const u = rand() - 0.5;
    const v = rand() - 0.5;
    const hx = size.x / 2;
    const hy = size.y / 2;
    const hz = size.z / 2;
    let x = 0;
    let y = 0;
    let z = 0;
    if (face === 0) { x = hx; y = u * size.y; z = v * size.z; }
    else if (face === 1) { x = -hx; y = u * size.y; z = v * size.z; }
    else if (face === 2) { y = hy; x = u * size.x; z = v * size.z; }
    else if (face === 3) { y = -hy; x = u * size.x; z = v * size.z; }
    else if (face === 4) { z = hz; x = u * size.x; y = v * size.y; }
    else { z = -hz; x = u * size.x; y = v * size.y; }
    out.push(origin.x + x, origin.y + y, origin.z + z);
  }
}

function sprinkleLine(out: number[], a: THREE.Vector3, b: THREE.Vector3, count: number) {
  for (let i = 0; i < count; i++) {
    const t = i / Math.max(1, count - 1);
    out.push(
      THREE.MathUtils.lerp(a.x, b.x, t),
      THREE.MathUtils.lerp(a.y, b.y, t),
      THREE.MathUtils.lerp(a.z, b.z, t),
    );
  }
}

function randomOnSphere(rand: () => number): THREE.Vector3 {
  const u = rand();
  const v = rand();
  const theta = 2 * Math.PI * u;
  const phi = Math.acos(2 * v - 1);
  return new THREE.Vector3(Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta));
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
