"use client";

import { useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Billboard, Line, OrbitControls, Text } from "@react-three/drei";
import * as THREE from "three";
import { Pause, Play, Radio, RotateCcw } from "lucide-react";
import { formatLapTime, getTeamAccent } from "@/lib/formatters";
import type { TelemetryEntry } from "@/types/telemetry";

interface CircuitDigitalTwinProps {
  circuitName: string;
  circuitCountry: string;
  entries: TelemetryEntry[];
  selectedEntryId: number | null;
  onSelectEntry: (entry: TelemetryEntry) => void;
  isLive?: boolean;
  liveLap?: number | null;
  totalLaps?: number | null;
}

// Closed 3D spline approximating Bahrain International Circuit (Sakhir)
const BAHRAIN_WAYPOINTS: [number, number, number][] = [
  [-4.4, 0.05, 3.2], // Start/Finish Straight -> T1
  [4.2, 0.08, 3.2], // T1 braking zone
  [4.8, 0.12, 2.2], // T1 tight right
  [2.5, 0.14, 1.3], // T2/T3 exit
  [4.5, 0.22, -0.8], // T4 uphill right
  [3.1, 0.18, -1.9], // T5
  [1.7, 0.14, -1.3], // T6
  [0.9, 0.12, -2.5], // T7
  [2.4, 0.08, -3.5], // T8 hairpin
  [-0.2, 0.06, -2.2], // T9/T10 tricky left-hander
  [-2.6, 0.08, -3.4], // Back straight entry
  [-4.7, 0.14, -2.1], // T11 fast left
  [-3.8, 0.18, -0.4], // T12 sweeping right
  [-5.1, 0.12, 0.6], // T13
  [-3.1, 0.06, 1.4], // Back straight towards T14
  [-5.2, 0.05, 2.5], // T14/T15 final corner onto main straight
];

function BahrainTrackScene({
  entries,
  selectedEntryId,
  onSelectEntry,
  isPlaying,
  speedMultiplier,
}: {
  entries: TelemetryEntry[];
  selectedEntryId: number | null;
  onSelectEntry: (entry: TelemetryEntry) => void;
  isPlaying: boolean;
  speedMultiplier: number;
}) {
  const { curve, linePoints, tubeGeometry, sectorMarkers } = useMemo(() => {
    const vectors = BAHRAIN_WAYPOINTS.map((p) => new THREE.Vector3(...p));
    const spline = new THREE.CatmullRomCurve3(vectors, true, "catmullrom", 0.45);
    const sampled = spline.getPoints(260);
    const pts = sampled.map((v) => [v.x, v.y, v.z] as [number, number, number]);
    const tube = new THREE.TubeGeometry(spline, 240, 0.09, 12, true);

    const sectors = [
      { label: "S1", point: spline.getPointAt(0.02), color: "#E10600" },
      { label: "S2", point: spline.getPointAt(0.35), color: "#FCD116" },
      { label: "S3", point: spline.getPointAt(0.71), color: "#F1F5F9" },
    ];

    return {
      curve: spline,
      linePoints: pts,
      tubeGeometry: tube,
      sectorMarkers: sectors,
    };
  }, []);

  return (
    <>
      <color attach="background" args={["#0A0B0D"]} />
      <fog attach="fog" args={["#0A0B0D", 14, 28]} />
      <ambientLight intensity={0.45} />
      <pointLight position={[0, 8, 0]} intensity={1.8} color="#F1F5F9" />
      <pointLight position={[-6, 4, -5]} intensity={1.3} color="#E10600" />

      {/* Matte Carbon Floor Grid */}
      <gridHelper args={[24, 24, "#2A2E35", "#15181C"]} position={[0, -0.04, 0]} />

      {/* Dark Asphalt Core */}
      <mesh geometry={tubeGeometry}>
        <meshStandardMaterial
          color="#1E2228"
          roughness={0.55}
          metalness={0.45}
        />
      </mesh>

      {/* Official F1 White / Red Telemetry Track Line */}
      <Line
        points={linePoints}
        color="#F1F5F9"
        lineWidth={2.5}
        position={[0, 0.1, 0]}
      />

      {/* Sector Gates */}
      {sectorMarkers.map((sector) => (
        <group key={sector.label} position={[sector.point.x, 0.3, sector.point.z]}>
          <mesh>
            <cylinderGeometry args={[0.04, 0.04, 0.55, 8]} />
            <meshBasicMaterial color={sector.color} />
          </mesh>
          <Billboard position={[0, 0.45, 0]}>
            <Text
              fontSize={0.22}
              color={sector.color}
              anchorX="center"
              anchorY="middle"
              outlineWidth={0.025}
              outlineColor="#07090E"
            >
              {sector.label}
            </Text>
          </Billboard>
        </group>
      ))}

      {/* Orbiting Car Telemetry Markers */}
      {entries.slice(0, 20).map((entry, idx) => (
        <CarMarker
          key={entry.race_entry_id}
          curve={curve}
          entry={entry}
          index={idx}
          isSelected={entry.race_entry_id === selectedEntryId}
          onSelect={() => onSelectEntry(entry)}
          isPlaying={isPlaying}
          speedMultiplier={speedMultiplier}
        />
      ))}
    </>
  );
}

function CarMarker({
  curve,
  entry,
  index,
  isSelected,
  onSelect,
  isPlaying,
  speedMultiplier,
}: {
  curve: THREE.CatmullRomCurve3;
  entry: TelemetryEntry;
  index: number;
  isSelected: boolean;
  onSelect: () => void;
  isPlaying: boolean;
  speedMultiplier: number;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const progressRef = useRef((1 - index * 0.045 + 1) % 1);

  const paceFactor = useMemo(() => {
    if (!entry.best_lap_time || entry.best_lap_time <= 0) return 0.042;
    return (93.0 / entry.best_lap_time) * 0.045;
  }, [entry.best_lap_time]);

  const markerColor = isSelected
    ? "#E10600"
    : index === 0
      ? "#E10600"
      : index < 3
        ? "#FCD116"
        : getTeamAccent(entry.team);

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    if (isPlaying) {
      progressRef.current =
        (progressRef.current + delta * paceFactor * speedMultiplier) % 1;
    }
    const pos = curve.getPointAt(progressRef.current);
    groupRef.current.position.set(pos.x, pos.y + 0.18, pos.z);
  });

  const showLabel = isSelected || index === 0;
  const labelText = `P${entry.finishing_position ?? index + 1} #${entry.driver_number} ${entry.driver_name.split(" ").pop()?.toUpperCase() ?? ""
    }`;

  return (
    <group ref={groupRef} onClick={(e) => { e.stopPropagation(); onSelect(); }}>
      <mesh>
        <sphereGeometry args={[isSelected ? 0.2 : 0.13, 16, 16]} />
        <meshStandardMaterial
          color={markerColor}
          emissive={markerColor}
          emissiveIntensity={isSelected ? 2.2 : 1.3}
        />
      </mesh>
      {isSelected && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.06, 0]}>
          <ringGeometry args={[0.25, 0.34, 24]} />
          <meshBasicMaterial color="#E10600" side={THREE.DoubleSide} />
        </mesh>
      )}
      <Billboard position={[0, 0.48, 0]} visible={showLabel}>
        <Text
          fontSize={0.22}
          color={isSelected ? "#E10600" : "#FCD116"}
          anchorX="center"
          anchorY="middle"
          outlineWidth={0.03}
          outlineColor="#0A0B0D"
        >
          {labelText}
        </Text>
      </Billboard>
    </group>
  );
}

export function CircuitDigitalTwin({
  circuitName,
  circuitCountry,
  entries,
  selectedEntryId,
  onSelectEntry,
  isLive = false,
  liveLap = null,
  totalLaps = null,
}: CircuitDigitalTwinProps) {
  const [isPlaying, setIsPlaying] = useState(true);
  const [speedMultiplier, setSpeedMultiplier] = useState(1);
  const controlsRef = useRef<React.ComponentRef<typeof OrbitControls>>(null);

  const selectedEntry =
    entries.find((e) => e.race_entry_id === selectedEntryId) ?? entries[0] ?? null;

  const handleResetCamera = () => {
    controlsRef.current?.reset();
  };

  return (
    <section className="glass-panel relative flex h-full min-h-[400px] flex-col overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.14] px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <Radio className="h-3.5 w-3.5 text-[#E10600]" />
          <div>
            <h2 className="font-display text-sm font-bold italic uppercase tracking-[0.14em] text-white">
              Track Map <span className="text-[#E10600]">{"//"}</span> 3D Digital Twin
            </h2>
            <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
              {circuitName} • {circuitCountry.toUpperCase()}
              {isLive && liveLap !== null
                ? ` • L${liveLap}${totalLaps ? `/${totalLaps}` : ""}`
                : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 font-mono text-[10px]">
          {isLive && (
            <span className="inline-flex items-center gap-1.5 border border-[#00D2BE]/60 bg-[#00D2BE]/12 px-2 py-1 font-semibold uppercase tracking-wider text-[#00D2BE]">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#00D2BE]" />
              LIVE
            </span>
          )}
          <button
            type="button"
            onClick={() => setIsPlaying((prev) => !prev)}
            className="inline-flex items-center gap-1 border border-white/[0.14] bg-[#0A0B0D] px-2.5 py-1 text-slate-200 transition hover:border-[#E10600] hover:text-white"
          >
            {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            {isPlaying ? "PAUSE" : "PLAY"}
          </button>

          <button
            type="button"
            onClick={() =>
              setSpeedMultiplier((prev) => (prev === 1 ? 2 : prev === 2 ? 4 : 1))
            }
            className="border border-[#FCD116]/50 bg-[#FCD116]/10 px-2 py-1 tabular-nums text-[#FCD116] transition hover:bg-[#FCD116]/20"
          >
            {speedMultiplier}X
          </button>

          <button
            type="button"
            onClick={handleResetCamera}
            title="Reset Camera"
            className="inline-flex items-center gap-1 border border-white/[0.14] bg-[#0A0B0D] px-2 py-1 text-slate-300 transition hover:border-white/40 hover:text-white"
          >
            <RotateCcw className="h-3 w-3" />
            CAM
          </button>
        </div>
      </header>

      <div className="relative flex-1 bg-[#0A0B0D]">
        <Canvas camera={{ position: [0, 8.2, 8.8], fov: 44 }}>
          <BahrainTrackScene
            entries={entries}
            selectedEntryId={selectedEntryId}
            onSelectEntry={onSelectEntry}
            isPlaying={isPlaying}
            speedMultiplier={speedMultiplier}
          />
          <OrbitControls
            ref={controlsRef}
            enableDamping
            dampingFactor={0.08}
            maxPolarAngle={Math.PI / 2.15}
            minDistance={4}
            maxDistance={18}
          />
        </Canvas>

        {/* Floating Bottom-Left Focused Car HUD */}
        {selectedEntry && (
          <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-end justify-between gap-2">
            <div className="border border-white/[0.14] border-l-2 border-l-[#E10600] bg-[#111316]/95 px-3 py-2">
              <div className="flex items-center gap-2 font-mono text-[9px] uppercase tracking-widest text-[#E10600]">
                <span>TELEMETRY LOCK</span>
                <span>•</span>
                <span>#{selectedEntry.driver_number}</span>
              </div>
              <div className="mt-0.5 font-display text-base font-bold italic uppercase tracking-wider text-white">
                {selectedEntry.driver_name}{" "}
                <span className="font-mono text-[10px] font-normal not-italic text-slate-400">
                  {selectedEntry.team}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap gap-3 font-mono text-[10px] tabular-nums">
                <span className="text-slate-400">
                  BEST:{" "}
                  <strong className="text-[#FCD116]">
                    {formatLapTime(selectedEntry.best_lap_time)}
                  </strong>
                </span>
                <span className="text-slate-400">
                  STINT:{" "}
                  <strong className="text-white">
                    {selectedEntry.current_compound.toUpperCase()} ({selectedEntry.stint_age}L)
                  </strong>
                </span>
                <span className="text-slate-400">
                  LAPS: <strong className="text-white">{selectedEntry.laps_completed}</strong>
                </span>
              </div>
            </div>

            <div className="border border-white/[0.14] bg-[#111316]/90 px-2.5 py-1 font-mono text-[9px] uppercase tracking-widest text-slate-400">
              DRAG TO ORBIT • SCROLL TO ZOOM
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
