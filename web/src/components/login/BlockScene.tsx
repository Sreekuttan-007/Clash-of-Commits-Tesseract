import { Sparkles } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer, Vignette } from "@react-three/postprocessing";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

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

function Blocks({ linked, total, pulseKey, reduced }: BlockSceneProps) {
  const { viewport, invalidate } = useThree();
  const mesh = useRef<THREE.InstancedMesh>(null);
  const lines = useRef<THREE.LineSegments>(null);
  const pulse = useRef<THREE.Mesh>(null);
  const blend = useRef<Float32Array>(new Float32Array(total));
  const pulseStart = useRef<number | null>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colour = useMemo(() => new THREE.Color(), []);

  const layout = useMemo(() => {
    const rand = random(7);
    const { width: w, height: h } = viewport;
    const scatter = Array.from({ length: total }, () => ({
      position: new THREE.Vector3((rand() - 0.5) * w * 0.95, (rand() - 0.5) * h * 0.9, -3 + rand() * 3.5),
      rotation: new THREE.Euler(rand() * Math.PI, rand() * Math.PI, 0),
      phase: rand() * Math.PI * 2,
      spin: 0.2 + rand() * 0.4,
    }));
    // The finished chain runs along the lower band of the panel, below the copy.
    const chain = Array.from({ length: total }, (_, i) => {
      const u = total === 1 ? 0 : i / (total - 1);
      return new THREE.Vector3((u - 0.5) * w * 0.84, -h * 0.33 + Math.sin(u * Math.PI * 2) * h * 0.045, 0);
    });
    return { scatter, chain };
  }, [viewport, total]);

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
    const step = 1 - Math.exp(-Math.min(delta, 0.1) * 9); // about 400ms to settle
    let glow = 0;

    if (pulseStart.current === -1) pulseStart.current = time;
    const pulseProgress = pulseStart.current === null ? 1 : (time - pulseStart.current) / PULSE_SECONDS;
    if (pulseProgress < 1) glow = Math.sin(pulseProgress * Math.PI);

    for (let i = 0; i < total; i++) {
      const target = i < linked ? 1 : 0;
      const b = reduced ? target : blend.current[i]! + (target - blend.current[i]!) * step;
      blend.current[i] = b;
      const k = easeOutCubic(b);
      const s = layout.scatter[i]!;
      const float = reduced ? 0 : 1 - k;

      current[i]!
        .copy(s.position)
        .add(new THREE.Vector3(Math.sin(time * 0.6 + s.phase) * 0.15 * float, Math.cos(time * 0.5 + s.phase) * 0.2 * float, 0))
        .lerp(layout.chain[i]!, k);
      dummy.position.copy(current[i]!);
      dummy.rotation.set(
        (s.rotation.x + time * s.spin * float) * (1 - k),
        (s.rotation.y + time * s.spin * float) * (1 - k) + k * Math.PI * 0.25,
        0,
      );
      dummy.scale.setScalar(0.9 - k * 0.15 + glow * 0.2 * k);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
      colour.copy(SCATTERED).lerp(LINKED, k);
      m.setColorAt(i, colour);
    }
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;

    // A link draws on from block i to block i+1 once both have arrived.
    for (let i = 0; i < total - 1; i++) {
      const draw = Math.min(1, Math.max(0, (Math.min(blend.current[i]!, blend.current[i + 1]!) - 0.55) / 0.45));
      const a = current[i]!;
      const end = a.clone().lerp(current[i + 1]!, draw);
      positions.set([a.x, a.y, a.z, end.x, end.y, end.z], i * 6);
    }
    if (lines.current) {
      const attr = lines.current.geometry.getAttribute("position") as THREE.BufferAttribute;
      attr.needsUpdate = true;
      (lines.current.material as THREE.LineBasicMaterial).opacity = 0.55 + glow * 0.45;
    }

    // The light pulse travels the finished chain once.
    if (pulse.current) {
      pulse.current.visible = pulseProgress < 1 && !reduced;
      if (pulse.current.visible) {
        const along = pulseProgress * (total - 1);
        const i = Math.min(Math.floor(along), total - 2);
        pulse.current.position.copy(current[i]!).lerp(current[i + 1]!, along - i);
      }
    }
  });

  return (
    <>
      <instancedMesh ref={mesh} args={[ROUNDED, undefined, total]}>
        <meshPhysicalMaterial roughness={0.22} metalness={0.05} clearcoat={1} clearcoatRoughness={0.15} emissive="#ffffff" emissiveIntensity={0.06} />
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
