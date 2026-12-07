import * as THREE from "three";

export const PING_SLOTS = 4;

export type SonarRig = {
  material: THREE.ShaderMaterial;
  shells: THREE.Mesh[];
  fire: (origin: THREE.Vector3, range: number, kind: number, time: number) => void;
  update: (time: number) => void;
  dispose: () => void;
};

const SPEED = 36;

export function createSonar(scene: THREE.Scene, pointSize: number): SonarRig {
  const sprite = pointSprite();
  const uOx = new Float32Array(PING_SLOTS);
  const uOy = new Float32Array(PING_SLOTS);
  const uOz = new Float32Array(PING_SLOTS);
  const uStart = new Float32Array(PING_SLOTS).fill(-1);
  const uRange = new Float32Array(PING_SLOTS);
  const uKind = new Float32Array(PING_SLOTS);

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uT: { value: 0 },
      uOx: { value: uOx },
      uOy: { value: uOy },
      uOz: { value: uOz },
      uStart: { value: uStart },
      uRange: { value: uRange },
      uKind: { value: uKind },
      uSpeed: { value: SPEED },
      uSize: { value: pointSize },
      uMap: { value: sprite },
    },
    vertexShader: `
      uniform float uT;
      uniform float uOx[4];
      uniform float uOy[4];
      uniform float uOz[4];
      uniform float uStart[4];
      uniform float uRange[4];
      uniform float uKind[4];
      uniform float uSpeed;
      uniform float uSize;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vec3 col = vec3(0.74, 0.86, 0.9);
        float alpha = 0.0;
        for (int i = 0; i < 4; i++) {
          float start = uStart[i];
          if (start < 0.0) continue;
          float age = uT - start;
          if (age < 0.0) continue;
          float dist = distance(world.xyz, vec3(uOx[i], uOy[i], uOz[i]));
          float range = uRange[i];
          if (dist > range) continue;
          float radius = age * uSpeed;
          float delta = radius - dist;
          float edge = exp(-abs(delta) * 1.35);
          float linger = exp(-max(delta, 0.0) * 0.05) * step(0.0, delta);
          float spark = max(edge, linger * 0.92);
          float travel = range / uSpeed;
          spark *= 1.0 - smoothstep(travel + 0.35, travel + 2.4, age);
          if (uKind[i] > 0.5) {
            col = mix(col, vec3(0.93, 0.62, 0.22), clamp(spark, 0.0, 1.0));
          }
          alpha += spark;
        }
        vColor = col;
        vAlpha = clamp(alpha, 0.0, 1.0);
        vec4 mv = viewMatrix * world;
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uSize * clamp(70.0 / max(0.35, -mv.z), 0.45, 6.5);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        if (vAlpha < 0.015) discard;
        float sprite = texture2D(uMap, gl_PointCoord).a;
        float a = sprite * vAlpha;
        if (a < 0.02) discard;
        gl_FragColor = vec4(vColor * a, a);
      }
    `,
  });

  const shellGeo = new THREE.SphereGeometry(1, 28, 18);
  const shells: THREE.Mesh[] = [];
  for (let i = 0; i < PING_SLOTS; i++) {
    const shellMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      toneMapped: false,
      uniforms: {
        uColor: { value: new THREE.Color("#d7e7ec") },
        uAlpha: { value: 0 },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vWorld;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          vNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: `
        varying vec3 vNormal;
        varying vec3 vWorld;
        uniform vec3 uColor;
        uniform float uAlpha;
        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorld);
          float fres = pow(1.0 - abs(dot(normalize(vNormal), viewDir)), 1.7);
          float a = fres * uAlpha;
          if (a < 0.015) discard;
          gl_FragColor = vec4(uColor * a, a);
        }
      `,
    });
    const mesh = new THREE.Mesh(shellGeo, shellMat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    shells.push(mesh);
  }

  let cursor = 0;

  return {
    material,
    shells,
    fire(origin, range, kind, time) {
      const i = cursor % PING_SLOTS;
      cursor += 1;
      uOx[i] = origin.x;
      uOy[i] = origin.y;
      uOz[i] = origin.z;
      uStart[i] = time;
      uRange[i] = range;
      uKind[i] = kind;
      const shell = shells[i];
      if (!shell) return;
      shell.visible = true;
      shell.position.copy(origin);
      const mat = shell.material as THREE.ShaderMaterial;
      (mat.uniforms.uColor.value as THREE.Color).set(kind > 0.5 ? "#d3923e" : "#d7e7ec");
    },
    update(time) {
      material.uniforms.uT.value = time;
      for (let i = 0; i < PING_SLOTS; i++) {
        const shell = shells[i];
        if (!shell) continue;
        const start = uStart[i] ?? -1;
        if (start < 0) {
          shell.visible = false;
          continue;
        }
        const age = time - start;
        const range = uRange[i] ?? 0;
        const radius = age * SPEED;
        const mat = shell.material as THREE.ShaderMaterial;
        const done = age > range / SPEED + 2.5;
        if (start < 0 || age < 0 || done) {
          shell.visible = false;
          mat.uniforms.uAlpha.value = 0;
          if (done) uStart[i] = -1;
          continue;
        }
        if (radius > range + 0.8) {
          shell.visible = false;
          mat.uniforms.uAlpha.value = 0;
          continue;
        }
        shell.visible = true;
        shell.scale.setScalar(Math.max(0.15, radius));
        const travel = Math.max(0.35, range / SPEED);
        const life = 1 - THREE.MathUtils.smoothstep(age, 0.12, travel + 0.15);
        mat.uniforms.uAlpha.value = life * 0.42;
      }
    },
    dispose() {
      material.dispose();
      sprite.dispose();
      shellGeo.dispose();
      for (const shell of shells) {
        shell.removeFromParent();
        (shell.material as THREE.Material).dispose();
      }
    },
  };
}

export function makePoints(positions: number[], material: THREE.Material): THREE.Points {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  return points;
}

function pointSprite(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);
  const grd = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.35, "rgba(255,255,255,0.75)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}
