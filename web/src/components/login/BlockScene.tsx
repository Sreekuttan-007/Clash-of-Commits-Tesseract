import { Sparkles } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer, Vignette } from "@react-three/postprocessing";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

/** How far the address chain is linked, and when to run the completion pulse. */
export interface BlockSceneProps {
  /** How many blocks, in order, have joined the chain. */
  linked: number;
  total: number;
  /** Changes once the chain is complete: a light pulse runs along it. */
  pulseKey: number | null;
  reduced: boolean;
}

const PULSE_SECONDS = 0.9;
// Unlinked: a soft coral, the warm complement of the forest green. Linked: bright mint.
const SCATTERED = new THREE.Color("#e8806d");
const LINKED = new THREE.Color("#5fe3a6");

/** Small seeded PRNG so the scatter looks the same on every visit. */
function random(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Glossy rounded blocks, shared by every instance. */
const ROUNDED = new RoundedBoxGeometry(0.3, 0.3, 0.3, 3, 0.06);

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

/** One frame of a block's progress toward its target; reduced motion jumps straight there. */
const blendToward = (was: number | undefined, target: number, step: number, reduced: boolean) =>
  reduced ? target : (was ?? 0) + (target - (was ?? 0)) * step;

/** Blocks ease toward their target at this rate (about 400 ms to settle); long frames are capped. */
const SETTLE_RATE = 9;
const MAX_FRAME_SECONDS = 0.1;
/** Idle float of a scattered block: amplitude and speed on each axis. */
const FLOAT = { x: 0.15, y: 0.2, speedX: 0.6, speedY: 0.5 };
/** A link starts drawing once both of its blocks are 55% of the way into the chain. */
const LINK_START = 0.55;
const LINK_SPAN = 1 - LINK_START;
const LINE_OPACITY = { base: 0.55, glow: 0.45 };
/** Linked blocks shrink slightly and swell with the pulse. */
const SCALE = { scattered: 0.9, linkedShrink: 0.15, pulseSwell: 0.2 };

interface Layout {
  scatter: { position: THREE.Vector3; rotation: THREE.Euler; phase: number; spin: number }[];
  chain: THREE.Vector3[];
}

/** Scratch objects reused every frame, so the animation allocates nothing while it runs. */
const scratch = { offset: new THREE.Vector3(), end: new THREE.Vector3() };

/** Moves each block between its scattered spot and its chain slot, and colours it coral to mint. */
function updateBlocks(
  m: THREE.InstancedMesh,
  frame: { time: number; step: number; glow: number },
  ctx: {
    linked: number;
    total: number;
    reduced: boolean;
    layout: Layout;
    blend: Float32Array;
    current: THREE.Vector3[];
    dummy: THREE.Object3D;
    colour: THREE.Color;
  },
): void {
  const { time, step, glow } = frame;
  const { linked, total, reduced, layout, blend, current, dummy, colour } = ctx;
  for (let i = 0; i < total; i++) {
    const s = layout.scatter[i];
    const at = current[i];
    const slot = layout.chain[i];
    if (!s || !at || !slot) continue;
    const b = blendToward(blend[i], i < linked ? 1 : 0, step, reduced);
    blend[i] = b;
    const k = easeOutCubic(b);
    const float = reduced ? 0 : 1 - k;

    scratch.offset.set(
      Math.sin(time * FLOAT.speedX + s.phase) * FLOAT.x * float,
      Math.cos(time * FLOAT.speedY + s.phase) * FLOAT.y * float,
      0,
    );
    at.copy(s.position).add(scratch.offset).lerp(slot, k);
    dummy.position.copy(at);
    dummy.rotation.set(
      (s.rotation.x + time * s.spin * float) * (1 - k),
      (s.rotation.y + time * s.spin * float) * (1 - k) + k * Math.PI * 0.25,
      0,
    );
    dummy.scale.setScalar(SCALE.scattered - k * SCALE.linkedShrink + glow * SCALE.pulseSwell * k);
    dummy.updateMatrix();
    m.setMatrixAt(i, dummy.matrix);
    colour.copy(SCATTERED).lerp(LINKED, k);
    m.setColorAt(i, colour);
  }
  m.instanceMatrix.needsUpdate = true;
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
}

/** Draws each link from block i toward block i+1 once both have arrived. */
function updateLinks(positions: Float32Array, blend: Float32Array, current: THREE.Vector3[], total: number): void {
  for (let i = 0; i < total - 1; i++) {
    const a = current[i];
    const b = current[i + 1];
    if (!a || !b) continue;
    const draw = Math.min(1, Math.max(0, (Math.min(blend[i] ?? 0, blend[i + 1] ?? 0) - LINK_START) / LINK_SPAN));
    const end = scratch.end.copy(a).lerp(b, draw);
    const o = i * 6;
    positions[o] = a.x;
    positions[o + 1] = a.y;
    positions[o + 2] = a.z;
    positions[o + 3] = end.x;
    positions[o + 4] = end.y;
    positions[o + 5] = end.z;
  }
}

/** The light pulse travels the finished chain once; hidden otherwise and with reduced motion. */
function updatePulse(orb: THREE.Mesh, progress: number, current: THREE.Vector3[], reduced: boolean): void {
  orb.visible = progress < 1 && !reduced;
  if (!orb.visible) return;
  const along = progress * (current.length - 1);
  const i = Math.min(Math.floor(along), current.length - 2);
  const from = current[i];
  const to = current[i + 1];
  if (from && to) orb.position.copy(from).lerp(to, along - i);
}

/** A fixed seed, so the scattered blocks land in the same places on every visit. */
const LAYOUT_SEED = 7;

/** Where each block floats while scattered, and its slot in the finished chain (the panel's lower band). */
function layoutFor({ width: w, height: h }: { width: number; height: number }, total: number): Layout {
  const rand = random(LAYOUT_SEED);
  const scatter = Array.from({ length: total }, () => ({
    position: new THREE.Vector3((rand() - 0.5) * w * 0.95, (rand() - 0.5) * h * 0.9, -3 + rand() * 3.5),
    rotation: new THREE.Euler(rand() * Math.PI, rand() * Math.PI, 0),
    phase: rand() * Math.PI * 2,
    spin: 0.2 + rand() * 0.4,
  }));
  const chain = Array.from({ length: total }, (_, i) => {
    const u = total === 1 ? 0 : i / (total - 1);
    return new THREE.Vector3((u - 0.5) * w * 0.84, -h * 0.33 + Math.sin(u * Math.PI * 2) * h * 0.045, 0);
  });
  return { scatter, chain };
}

/** Brightens the link lines while the pulse runs. */
function updateLineGlow(lines: THREE.LineSegments, glow: number): void {
  const attr = lines.geometry.getAttribute("position") as THREE.BufferAttribute;
  attr.needsUpdate = true;
  (lines.material as THREE.LineBasicMaterial).opacity = LINE_OPACITY.base + glow * LINE_OPACITY.glow;
}

function Blocks({ linked, total, pulseKey, reduced }: BlockSceneProps) {
  const { viewport, invalidate } = useThree();
  const mesh = useRef<THREE.InstancedMesh>(null);
  const lines = useRef<THREE.LineSegments>(null);
  const pulse = useRef<THREE.Mesh>(null);
  const blend = useRef<Float32Array>(new Float32Array(total));
  const pulseStart = useRef<number | null>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colour = useMemo(() => new THREE.Color(), []);

  const layout = useMemo(() => layoutFor(viewport, total), [viewport, total]);

  // Restart the pulse whenever the chain completes.
  useEffect(() => {
    pulseStart.current = pulseKey === null ? null : -1;
    invalidate();
  }, [pulseKey, invalidate]);

  const positions = useMemo(() => new Float32Array(Math.max(total - 1, 1) * 6), [total]);
  const current = useMemo(() => Array.from({ length: total }, () => new THREE.Vector3()), [total]);

  useFrame((state, delta) => {
    const m = mesh.current;
    if (!m) return;
    const time = state.clock.elapsedTime;
    const step = 1 - Math.exp(-Math.min(delta, MAX_FRAME_SECONDS) * SETTLE_RATE);

    if (pulseStart.current === -1) pulseStart.current = time;
    const pulseProgress = pulseStart.current === null ? 1 : (time - pulseStart.current) / PULSE_SECONDS;
    const glow = pulseProgress < 1 ? Math.sin(pulseProgress * Math.PI) : 0;

    updateBlocks(
      m,
      { time, step, glow },
      { linked, total, reduced, layout, blend: blend.current, current, dummy, colour },
    );
    updateLinks(positions, blend.current, current, total);
    if (lines.current) updateLineGlow(lines.current, glow);
    if (pulse.current) updatePulse(pulse.current, pulseProgress, current, reduced);
  });

  return (
    <>
      <instancedMesh ref={mesh} args={[ROUNDED, undefined, total]}>
        <meshPhysicalMaterial
          roughness={0.22}
          metalness={0.05}
          clearcoat={1}
          clearcoatRoughness={0.15}
          emissive="#ffffff"
          emissiveIntensity={0.06}
        />
      </instancedMesh>
      <lineSegments ref={lines}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        </bufferGeometry>
        <lineBasicMaterial color="#b8ffe0" transparent opacity={0.55} toneMapped={false} />
      </lineSegments>
      <mesh ref={pulse} visible={false}>
        <sphereGeometry args={[0.13, 16, 16]} />
        <meshBasicMaterial color="#ffffff" toneMapped={false} />
      </mesh>
    </>
  );
}

/** The camera leans gently toward the mouse, for depth. The canvas itself never takes pointer events. */
function Parallax({ reduced }: { reduced: boolean }) {
  const pointer = useRef({ x: 0, y: 0 });
  useEffect(() => {
    const move = (e: PointerEvent) => {
      pointer.current = { x: (e.clientX / window.innerWidth) * 2 - 1, y: (e.clientY / window.innerHeight) * 2 - 1 };
    };
    window.addEventListener("pointermove", move);
    return () => window.removeEventListener("pointermove", move);
  }, []);
  useFrame(({ camera }) => {
    if (reduced) return;
    camera.position.x += (pointer.current.x * 0.8 - camera.position.x) * 0.03;
    camera.position.y += (-pointer.current.y * 0.5 - camera.position.y) * 0.03;
    camera.lookAt(0, 0, 0);
  });
  return null;
}

/** Scattered blocks that link into a chain as a wallet address is entered. Decorative only. */
export default function BlockScene(props: BlockSceneProps) {
  return (
    <Canvas
      aria-hidden
      className="!absolute inset-0"
      style={{ pointerEvents: "none" }}
      dpr={[1, 2]}
      camera={{ position: [0, 0, 10], fov: 45 }}
      gl={{ antialias: true, powerPreference: "low-power" }}
      frameloop={props.reduced ? "demand" : "always"}
    >
      {/* The banner green lives in the scene, so the glow pass has a real background to bloom against. */}
      <color attach="background" args={["#0f3b2c"]} />
      <fog attach="fog" args={["#0f3b2c", 9, 22]} />
      <ambientLight intensity={0.7} />
      <directionalLight position={[4, 6, 8]} intensity={1.2} />
      <pointLight position={[-3, -3, 4]} intensity={6} distance={14} color="#4fd1a1" />
      {/* A perspective grid floor below the chain. */}
      <gridHelper args={[40, 40, "#2a7a5c", "#1a5240"]} position={[0, -3.2, -2]} />
      {!props.reduced && <Sparkles count={70} scale={[14, 8, 6]} size={2} speed={0.3} opacity={0.55} color="#9ff5d0" />}
      <Blocks {...props} />
      <Parallax reduced={props.reduced} />
      <EffectComposer>
        <Bloom mipmapBlur intensity={1.1} luminanceThreshold={0.5} luminanceSmoothing={0.25} />
        <Vignette offset={0.3} darkness={0.5} />
      </EffectComposer>
    </Canvas>
  );
}
