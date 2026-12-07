import * as THREE from "three";
import { createAudio } from "./audio";
import { createHud, type Hud } from "./hud";
import { createSonar } from "./sonar";
import {
  D2W,
  FLOOR_DEPTH,
  START_DEPTH,
  buildWorld,
  isLowTier,
  yOf,
  type World,
} from "./world";

export type AbyssHandle = { destroy: () => void };

type HydroMode = "home" | "acquire" | "split" | "track";

type PendingPing = {
  at: number;
  origin: THREE.Vector3;
  range: number;
  kind: number;
};

declare global {
  interface Window {
    __abyssTest?: {
      getDepth: () => number;
      getWinch: () => number;
      setWinch: (depth: number) => void;
      setKeys: (codes: string[]) => void;
      getAim: () => number;
      fire: (charge: number) => void;
      getPings: () => number;
      getLift: () => number;
    };
  }
}

export function startAbyss(canvas: HTMLCanvasElement, host: HTMLElement): AbyssHandle {
  const low = isLowTier();
  const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  let reduced = reducedQuery.matches;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !low,
    alpha: false,
    powerPreference: "high-performance",
  });
  renderer.setClearColor(0x04181e, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const sonar = createSonar(new THREE.Scene(), low ? 2.4 : 1.7);
  const world = buildWorld(sonar.material, low ? 1.35 : 1);
  for (const shell of sonar.shells) world.scene.add(shell);

  const audio = createAudio();
  const keys = new Set<string>();
  const pending: PendingPing[] = [];
  const look = new THREE.Vector3();
  const hydroPos = new THREE.Vector3();
  const lurkerGoal = new THREE.Vector3();
  const steerQuat = new THREE.Quaternion();

  let winch = START_DEPTH;
  let depth = START_DEPTH;
  let lift = 0;
  let liftTarget = 0;
  let breath = 0;
  let breathTarget = 0;
  let charge = 0;
  let charging = false;
  let pointerAimX = 0;
  let pointerAimY = 0;
  let keyAim = 0;
  let time = 0;
  let pings = 0;
  let idle = 1;
  let hintLatched = false;
  let hydroMode: HydroMode = "home";
  let hydroT = 0;
  let tracking = false;
  let finale = 0;
  let finaleSilenced = false;
  let replayShown = false;
  let lastCharge = 0;
  let touchId: number | null = null;
  let lastX = 0;
  let lastY = 0;
  const abort = new AbortController();
  const signal = abort.signal;

  let muted = false;
  const hud: Hud = createHud(host, {
    onSonarDown: beginCharge,
    onSonarUp: endCharge,
    onToggleMute: () => {
      muted = !muted;
      audio.unlock();
      audio.setMuted(muted);
      hud.setMuted(muted);
    },
    onReplay: () => {
      audio.unlock();
      fire(Math.max(lastCharge, 1));
    },
    onStep: (direction) => {
      winch = clamp(winch + direction * 48, 8, 1160);
      idle = 0;
    },
  });
  hud.setSteppers(reduced);
  hud.setMuted(false);

  const timer = new THREE.Timer();
  timer.connect(document);

  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 140 : 0.085;
    winch = clamp(winch + event.deltaY * unit, 8, 1160);
    idle = 0;
  };
  window.addEventListener("wheel", onWheel, { passive: false, signal });
  window.addEventListener("keydown", onKeyDown, { signal });
  window.addEventListener("keyup", onKeyUp, { signal });
  window.addEventListener("blur", releaseHold, { signal });
  window.addEventListener("pointermove", onPointerMove, { signal });
  window.addEventListener("touchstart", onTouchStart, { passive: true, signal });
  window.addEventListener("touchmove", onTouchMove, { passive: false, signal });
  window.addEventListener("touchend", onTouchEnd, { signal });
  window.addEventListener("touchcancel", onTouchEnd, { signal });
  reducedQuery.addEventListener("change", () => {
    reduced = reducedQuery.matches;
    hud.setSteppers(reduced);
  });
  const resize = () => {
    const width = host.clientWidth || window.innerWidth;
    const height = host.clientHeight || window.innerHeight;
    if (width < 2 || height < 2) return;
    const ratio = low ? Math.min(window.devicePixelRatio || 1, 1) * 0.8 : Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    world.camera.aspect = width / height;
    world.camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  renderer.setAnimationLoop(frame);

  window.__abyssTest = {
    getDepth: () => depth,
    getWinch: () => winch,
    setWinch: (value) => {
      winch = value;
    },
    setKeys: (codes) => {
      keys.clear();
      for (const code of codes) keys.add(code);
    },
    getAim: () => pointerAimX + keyAim,
    fire: (amount) => fire(amount),
    getPings: () => pings,
    getLift: () => lift,
  };

  function beginCharge() {
    if (charging) return;
    audio.unlock();
    charging = true;
    charge = 0;
    audio.chargeStart();
    hud.setCharging(true);
  }

  function endCharge() {
    if (!charging) return;
    charging = false;
    audio.chargeStop();
    hud.setCharging(false);
    hud.setCharge(0);
    const fired = charge;
    charge = 0;
    fire(fired);
  }

  function releaseHold() {
    keys.clear();
    if (charging) endCharge();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.code === "Space") {
      event.preventDefault();
      if (!event.repeat) beginCharge();
      return;
    }
    keys.add(event.code);
  }

  function onKeyUp(event: KeyboardEvent) {
    keys.delete(event.code);
    if (event.code === "Space") endCharge();
  }

  function onPointerMove(event: PointerEvent) {
    if (event.pointerType !== "mouse") return;
    const width = window.innerWidth || 1;
    const height = window.innerHeight || 1;
    pointerAimX = (event.clientX / width - 0.5) * 2;
    pointerAimY = (event.clientY / height - 0.5) * 2;
  }

  function onTouchStart(event: TouchEvent) {
    if (isControl(event.target)) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    touchId = touch.identifier;
    lastX = touch.clientX;
    lastY = touch.clientY;
  }

  function onTouchMove(event: TouchEvent) {
    if (touchId === null) return;
    const touch = Array.from(event.changedTouches).find((item) => item.identifier === touchId);
    if (!touch) return;
    const dx = touch.clientX - lastX;
    const dy = touch.clientY - lastY;
    lastX = touch.clientX;
    lastY = touch.clientY;
    if (Math.abs(dy) >= Math.abs(dx)) {
      winch = clamp(winch + -dy * 0.24, 8, 1160);
      idle = 0;
    } else {
      pointerAimX = clamp(pointerAimX + dx * 0.005, -1, 1);
    }
    event.preventDefault();
  }

  function onTouchEnd(event: TouchEvent) {
    const touch = Array.from(event.changedTouches).find((item) => item.identifier === touchId);
    if (touch) touchId = null;
  }

  function fire(amount: number) {
    pings += 1;
    lastCharge = amount;
    const origin = world.camera.getWorldPosition(new THREE.Vector3());
    const range = pingRange(amount, depth);
    sonar.fire(origin, range, 0, time);
    audio.pulse(amount);
    const finalePing = depth > FLOOR_DEPTH - 80 && amount > 0.82;
    if (finalePing) {
      startFinale();
    } else {
      const reply = origin.clone();
      reply.y -= Math.min(16, range * 0.48);
      reply.x += 2.4;
      pending.push({ at: time + 2.05, origin: reply, range: range * 0.9, kind: 1 });
    }
    if (!hintLatched) {
      hintLatched = true;
      hud.setHint(coarse ? "Przesuń w górę, żeby zejść" : "Przewiń albo strzałki, żeby zejść");
    }
    wakeHydros(origin);
  }

  function startFinale() {
    finale = 0.001;
    finaleSilenced = false;
    replayShown = false;
    breathTarget = 1;
    liftTarget = 56;
    hud.setReplayVisible(false);
    audio.resonance();
  }

  function wakeHydros(origin: THREE.Vector3) {
    let near = false;
    for (const rig of world.hydros) {
      rig.head.getWorldPosition(hydroPos);
      if (hydroPos.distanceTo(origin) < 18) near = true;
    }
    if (!near) return;
    hydroMode = "acquire";
    hydroT = 0;
    tracking = true;
  }

  function frame() {
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.05);
    time = timer.getElapsed();

    let vertical = 0;
    if (keys.has("KeyS") || keys.has("ArrowDown")) vertical += 1;
    if (keys.has("KeyW") || keys.has("ArrowUp")) vertical -= 1;
    if (vertical !== 0) {
      winch = clamp(winch + vertical * 34 * dt, 8, 1160);
      idle = 0;
    } else {
      idle += dt;
    }
    if (keys.has("KeyA") || keys.has("ArrowLeft")) keyAim = clamp(keyAim - dt * 0.85, -1, 1);
    else if (keys.has("KeyD") || keys.has("ArrowRight")) keyAim = clamp(keyAim + dt * 0.85, -1, 1);
    else keyAim += (0 - keyAim) * (1 - Math.exp(-dt * 4));

    if (charging) {
      charge = Math.min(1, charge + dt / 1.35);
      hud.setCharge(charge);
      audio.setCharge(charge);
    }

    if (finale > 0 && idle > 0.4) {
      lift += (liftTarget - lift) * (1 - Math.exp(-dt * 0.22));
    }
    const targetDepth = clamp(winch - lift, 6, 1160);
    depth += (targetDepth - depth) * (1 - Math.exp(-dt * (reduced ? 7 : 3.1)));
    breath += (breathTarget - breath) * (1 - Math.exp(-dt * 0.55));

    if (hintLatched && Math.abs(depth - START_DEPTH) > 16) hud.setHint(null);

    const bob = reduced ? 0 : Math.sin(time * 0.62) * 0.04;
    const camY = yOf(depth);
    const wreck = band(depth, 120, 155, 185, 215);
    const hydro = band(depth, 590, 640, 720, 790);
    const floor = smooth(depth, 980, 1055);
    const aimX = clamp(pointerAimX * 0.85 + keyAim, -1.2, 1.2);
    const camX = 0.55 + bob + hydro * 3.1;
    const camZ = 1.35 + floor * 6.2;
    world.camera.position.set(camX, camY + 0.25 + floor * 0.35, camZ);
    const ahead = 14 * (1 - Math.max(wreck, hydro)) + 3.2 * wreck + 2.2 * hydro;
    const openX = 0.4 * (1 - wreck) + 5.2 * wreck + 0.35 * hydro + aimX * 3.1;
    const openY = camY - ahead;
    const openZ = -0.25 * (1 - wreck) - 2 * wreck - 6.2 * hydro - pointerAimY * 1.1;
    const ribY = world.creature.position.y + 5.4;
    look.set(
      openX * (1 - floor) + aimX * 2.2 * floor,
      openY * (1 - floor) + ribY * floor,
      openZ * (1 - floor) - 5.2 * floor,
    );
    const relY = look.y - (camY + 0.25);
    const relX = look.x - camX;
    const relZ = look.z - camZ;
    if (Math.hypot(relX, relZ) > Math.abs(relY) * 1.15) world.camera.up.set(0, 1, 0);
    else world.camera.up.set(0, 0, -1);
    world.camera.lookAt(look);
    world.spot.target.position.copy(look);

    if (!reduced) {
      world.cable.position.x = Math.sin(time * 2.15) * 0.04;
      world.cable.position.z = Math.cos(time * 1.6) * 0.02;
    }
    world.loose.rotation.z = Math.sin(time * 1.25) * (reduced ? 0.04 : 0.32);
    world.loose.rotation.x = Math.cos(time * 0.9) * (reduced ? 0 : 0.18);

    const pulse = Math.sin(time * 0.42);
    world.creature.position.y = world.floorBase + lift * D2W * 1.12 + pulse * 0.8 * breath;
    const scale = 1 + pulse * 0.02 * breath;
    world.creature.scale.set(scale, scale, scale);
    driftSediment(dt);
    driftSnow();
    updateHydros(dt);
    updateLurker(dt);

    for (let i = pending.length - 1; i >= 0; i--) {
      const item = pending[i];
      if (!item || time < item.at) continue;
      sonar.fire(item.origin, item.range, item.kind, time);
      if (item.kind > 0) {
        audio.reply();
        hud.flashReturn();
      }
      pending.splice(i, 1);
    }
    sonar.update(time);
    audio.setDepth(depth);
    hud.setDepth(depth, lift > 2);

    if (finale > 0) {
      finale += dt;
      if (!finaleSilenced && finale > 3.4) {
        finaleSilenced = true;
        audio.silence();
      }
      if (!replayShown && finale > 7.6) {
        replayShown = true;
        hud.setReplayVisible(true);
      }
    }

    renderer.render(world.scene, world.camera);
  }

  function updateHydros(dt: number) {
    hydroT += dt;
    if (hydroMode === "acquire" && hydroT > 2.7) {
      hydroMode = "split";
      hydroT = 0;
    } else if (hydroMode === "split" && hydroT > 3.4) {
      hydroMode = "track";
    }
    world.hydros.forEach((rig, index) => {
      if (hydroMode === "home") {
        rig.head.quaternion.slerp(rig.home, 1 - Math.exp(-dt * 1.2));
        return;
      }
      if (hydroMode === "acquire") {
        steer(rig.head, world.camera.position, dt, 1.5);
        return;
      }
      if (index < 2) {
        rig.head.quaternion.slerp(rig.home, 1 - Math.exp(-dt * 0.8));
        return;
      }
      const tracked = lurkerGoal;
      world.lurker.getWorldPosition(tracked);
      steer(rig.head, tracked, dt, hydroMode === "track" ? 1.8 : 1.1);
    });
  }

  function steer(head: THREE.Object3D, target: THREE.Vector3, dt: number, rate: number) {
    steerQuat.copy(head.quaternion);
    head.lookAt(target);
    const aimed = head.quaternion.clone();
    head.quaternion.copy(steerQuat);
    head.quaternion.slerp(aimed, 1 - Math.exp(-dt * rate));
  }

  function updateLurker(dt: number) {
    if (!tracking) return;
    world.camera.getWorldPosition(lurkerGoal);
    lurkerGoal.x += 3.4;
    lurkerGoal.y += 2.6;
    lurkerGoal.z += 2.2;
    world.lurker.position.lerp(lurkerGoal, 1 - Math.exp(-dt * 0.28));
  }

  function driftSediment(dt: number) {
    const material = world.sediment.material as THREE.PointsMaterial;
    const attr = world.sediment.geometry.getAttribute("position") as THREE.BufferAttribute;
    material.opacity += ((breath > 0.2 ? 0.8 : 0) - material.opacity) * (1 - Math.exp(-dt * 1.4));
    if (breath < 0.05) return;
    for (let i = 0; i < attr.count; i++) {
      let y = attr.getY(i) + dt * (0.45 + (i % 5) * 0.08) * breath;
      if (y > 4.2) {
        const x = ((i * 17) % 100) / 100 - 0.5;
        const z = ((i * 29) % 100) / 100 - 0.5;
        attr.setXYZ(i, x * 26, 0.05, z * 26);
      } else {
        attr.setY(i, y);
      }
    }
    attr.needsUpdate = true;
  }

  function driftSnow() {
    const attr = world.snow.geometry.getAttribute("position") as THREE.BufferAttribute;
    const cam = world.camera.position;
    for (let i = 0; i < attr.count; i++) {
      let x = attr.getX(i);
      let y = attr.getY(i);
      let z = attr.getZ(i);
      if (y > cam.y + 8) y -= 16;
      if (y < cam.y - 8) y += 16;
      if (x > cam.x + 6) x -= 12;
      if (x < cam.x - 6) x += 12;
      if (z > cam.z + 6) z -= 12;
      if (z < cam.z - 6) z += 12;
      attr.setXYZ(i, x, y, z);
    }
    attr.needsUpdate = true;
  }

  function destroy() {
    abort.abort();
    observer.disconnect();
    timer.disconnect();
    renderer.setAnimationLoop(null);
    audio.destroy();
    hud.destroy();
    sonar.dispose();
    world.dispose();
    renderer.dispose();
    if (window.__abyssTest) delete window.__abyssTest;
  }

  return { destroy };
}

function pingRange(charge: number, depth: number): number {
  const tap = depth < 130 ? 38 : 12.5;
  const full = depth > 980 ? 128 : 84;
  const t = clamp(charge, 0, 1) ** 0.78;
  return tap + (full - tap) * t;
}

function band(value: number, a: number, b: number, c: number, d: number): number {
  const up = smooth(value, a, b);
  const down = 1 - smooth(value, c, d);
  return Math.min(up, down);
}

function smooth(value: number, edge0: number, edge1: number): number {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isControl(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest("button"));
}
