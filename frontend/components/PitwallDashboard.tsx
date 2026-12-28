"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Flag,
  Gauge,
  LayoutGrid,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Satellite,
  ShieldAlert,
  SlidersHorizontal,
} from "lucide-react";
import { AiCommsPanel } from "@/components/AiCommsPanel";
import { StrategySimulatorPanel } from "@/components/StrategySimulatorPanel";
import { TelemetryChartsPanel } from "@/components/TelemetryChartsPanel";
import { TimingTower } from "@/components/TimingTower";
import { formatLapTime } from "@/lib/formatters";
import type {
  CircuitInfo,
  LiveSource,
  LiveStreamFrame,
  RaceSummary,
  RaceTelemetryResponse,
  TelemetryEntry,
} from "@/types/telemetry";

const CircuitDigitalTwin = dynamic(
  () =>
    import("@/components/CircuitDigitalTwin").then(
      (mod) => mod.CircuitDigitalTwin
    ),
  {
    ssr: false,
    loading: () => (
      <div className="glass-panel flex h-full min-h-[420px] items-center justify-center rounded-2xl font-mono text-xs text-[#00F0FF]">
        INITIALIZING 3D CIRCUIT TWIN...
      </div>
    ),
  }
);

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

const WS_BASE_URL = API_BASE_URL.replace(/^http/i, "ws");

export function PitwallDashboard() {
  const [activeTab, setActiveTab] = useState<"command" | "charts" | "simulator">("command");
  const [source, setSource] = useState<LiveSource>("replay");
  const [races, setRaces] = useState<RaceSummary[]>([]);
  const [selectedRaceId, setSelectedRaceId] = useState<number | null>(null);
  const [telemetry, setTelemetry] = useState<RaceTelemetryResponse | null>(null);
  const [selectedEntryId, setSelectedEntryId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Live WebSocket stream state
  const wsRef = useRef<WebSocket | null>(null);
  const [wsStatus, setWsStatus] = useState<
    "disconnected" | "connecting" | "live" | "error"
  >("disconnected");
  const [wsError, setWsError] = useState<string | null>(null);
  const [liveEntries, setLiveEntries] = useState<TelemetryEntry[] | null>(null);
  const [liveLap, setLiveLap] = useState<number | null>(null);
  const [liveTotalLaps, setLiveTotalLaps] = useState<number | null>(null);
  const [liveRaceName, setLiveRaceName] = useState<string | null>(null);
  const [liveCircuit, setLiveCircuit] = useState<CircuitInfo | null>(null);
  const [streamSpeed, setStreamSpeed] = useState<number>(1);
  const [streamPaused, setStreamPaused] = useState(false);

  async function loadRacesAndTelemetry(targetRaceId?: number) {
    setLoading(true);
    setError(null);
    try {
      const racesRes = await fetch(`${API_BASE_URL}/races`);
      if (!racesRes.ok) {
        throw new Error(`Failed to fetch races (HTTP ${racesRes.status})`);
      }
      const racesData = (await racesRes.json()) as RaceSummary[];
      setRaces(racesData);

      let chosenId = targetRaceId ?? selectedRaceId;
      if (chosenId === null && racesData.length > 0) {
        const bahrain2024 = racesData.find((r) =>
          r.name.toLowerCase().includes("2024 bahrain")
        );
        chosenId = bahrain2024 ? bahrain2024.id : racesData[racesData.length - 1].id;
      }

      if (chosenId !== null) {
        setSelectedRaceId(chosenId);
        const telRes = await fetch(`${API_BASE_URL}/races/${chosenId}/telemetry`);
        if (!telRes.ok) {
          throw new Error(`Failed to fetch telemetry (HTTP ${telRes.status})`);
        }
        const telData = (await telRes.json()) as RaceTelemetryResponse;
        setTelemetry(telData);
        if (telData.entries.length > 0) {
          setSelectedEntryId((prev) =>
            telData.entries.some((e) => e.race_entry_id === prev)
              ? prev
              : telData.entries[0].race_entry_id
          );
        } else {
          setSelectedEntryId(null);
        }
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Backend telemetry link unavailable"
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadRacesAndTelemetry();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Connect WebSocket for live replay or OpenF1 streaming
  useEffect(() => {
    if (source === "replay" && selectedRaceId === null) {
      return;
    }

    const wsUrl =
      source === "openf1"
        ? `${WS_BASE_URL}/openf1/ws/live`
        : `${WS_BASE_URL}/live/${selectedRaceId}?speed=${streamSpeed}`;

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      setWsStatus("live");
      setWsError(null);
    };

    ws.onmessage = (event) => {
      try {
        const frame = JSON.parse(event.data) as LiveStreamFrame;
        if (frame.type === "error") {
          setWsError(frame.detail ?? "Telemetry stream error");
          setWsStatus("error");
          return;
        }
        if (frame.entries && frame.entries.length > 0) {
          setLiveEntries(frame.entries);
        }
        if (typeof frame.lap === "number") {
          setLiveLap(frame.lap);
        }
        if (typeof frame.total_laps === "number") {
          setLiveTotalLaps(frame.total_laps);
        }
        if (frame.race_name) {
          setLiveRaceName(frame.race_name);
        }
        if (frame.circuit) {
          setLiveCircuit(frame.circuit);
        }
        if (typeof frame.paused === "boolean") {
          setStreamPaused(frame.paused);
        }
        if (frame.type === "lap_update") {
          setWsStatus("live");
          setWsError(null);
        }
      } catch {
        setWsError("Received malformed WebSocket telemetry frame");
      }
    };

    ws.onerror = () => {
      setWsStatus("error");
      setWsError(
        source === "openf1"
          ? "Unable to connect to OpenF1 live feed"
          : "WebSocket stream connection failed"
      );
    };

    ws.onclose = () => {
      if (wsRef.current === ws) {
        wsRef.current = null;
        setWsStatus("disconnected");
      }
    };

    return () => {
      if (wsRef.current === ws) {
        wsRef.current = null;
      }
      ws.close();
    };
  }, [source, selectedRaceId, streamSpeed]);

  function sendStreamCommand(payload: Record<string, unknown>) {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  function handleSourceSwitch(nextSource: LiveSource) {
    if (nextSource === source) return;
    setLiveEntries(null);
    setLiveLap(null);
    setLiveTotalLaps(null);
    setLiveRaceName(null);
    setLiveCircuit(null);
    setWsError(null);
    setWsStatus("connecting");
    setStreamPaused(false);
    setSource(nextSource);
  }

  const isLive = wsStatus === "live";
  const entries = useMemo(
    () => liveEntries ?? telemetry?.entries ?? [],
    [liveEntries, telemetry]
  );
  const activeRaceName =
    (source === "openf1" ? liveRaceName : null) ??
    telemetry?.race.name ??
    "2024 Bahrain Grand Prix";
  const activeCircuitName =
    (source === "openf1" ? liveCircuit?.name : null) ??
    telemetry?.race.circuit.name ??
    "Bahrain International Circuit";
  const activeCircuitCountry =
    (source === "openf1" ? liveCircuit?.country : null) ??
    telemetry?.race.circuit.country ??
    "Bahrain";

  const selectedEntry: TelemetryEntry | null = useMemo(() => {
    return (
      entries.find((e) => e.race_entry_id === selectedEntryId) ??
      entries[0] ??
      null
    );
  }, [entries, selectedEntryId]);

  const sessionBestLap = useMemo(() => {
    return entries.reduce<number | null>((min, entry) => {
      if (entry.best_lap_time === null) return min;
      return min === null
        ? entry.best_lap_time
        : Math.min(min, entry.best_lap_time);
    }, null);
  }, [entries]);

  const leader = entries[0] ?? null;

  return (
    <div className="hud-grid-bg min-h-screen bg-[#07090E] text-[#E6EDF7]">
      <div className="mx-auto flex max-w-[1680px] flex-col gap-4 p-4 lg:p-5">
        {/* Top Command Header */}
        <header className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-3.5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#00F0FF]/40 bg-[#00F0FF]/10 shadow-[0_0_20px_rgba(0,240,255,0.2)]">
              <Gauge className="h-5 w-5 text-[#00F0FF]" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-base font-bold tracking-[0.24em] text-white">
                  PITWALL
                </h1>
                <span className="rounded border border-[#00F0FF]/40 bg-[#00F0FF]/10 px-2 py-0.5 font-mono text-[10px] font-semibold tracking-widest text-[#00F0FF]">
                  COMMAND CENTER
                </span>
              </div>
              <p className="font-mono text-[11px] text-slate-400">
                REAL-TIME TELEMETRY • 3D DIGITAL TWIN • AI RACE ENGINEER
              </p>
            </div>
          </div>

          {/* Live Race KPIs */}
          <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
            <div className="rounded-xl border border-white/10 bg-[#0A0F1A]/90 px-3 py-1.5">
              <div className="text-[9px] uppercase tracking-widest text-slate-400">
                P1 LEADER
              </div>
              <div className="font-semibold text-[#00F0FF]">
                {leader
                  ? `#${leader.driver_number} ${leader.driver_name.split(" ").pop()?.toUpperCase()}`
                  : "--"}
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#0A0F1A]/90 px-3 py-1.5">
              <div className="text-[9px] uppercase tracking-widest text-slate-400">
                FASTEST LAP
              </div>
              <div className="font-semibold text-[#FFB800]">
                {formatLapTime(sessionBestLap)}
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#0A0F1A]/90 px-3 py-1.5">
              <div className="text-[9px] uppercase tracking-widest text-slate-400">
                RACE DISTANCE
              </div>
              <div className="flex items-center gap-1 font-semibold text-white">
                <Flag className="h-3 w-3 text-[#00F0FF]" />
                {telemetry?.race.laps ?? "--"} LAPS
              </div>
            </div>
          </div>

          {/* Race Selector & Backend Link Status */}
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Select Race"
              value={selectedRaceId ?? ""}
              onChange={(e) => {
                const nextId = Number(e.target.value);
                if (nextId) void loadRacesAndTelemetry(nextId);
              }}
              className="rounded-xl border border-white/15 bg-[#0B101B] px-3 py-2 font-mono text-xs text-slate-100 focus:border-[#00F0FF]/60 focus:outline-none"
            >
              {races.map((race) => (
                <option key={race.id} value={race.id}>
                  {race.name} ({race.laps}L)
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void loadRacesAndTelemetry(selectedRaceId ?? undefined)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 font-mono text-xs text-slate-200 transition hover:border-[#00F0FF]/50 hover:text-[#00F0FF]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              SYNC
            </button>

            <div
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[11px] font-semibold ${
                error || wsStatus === "error"
                  ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
                  : isLive
                    ? "border-emerald-400/50 bg-emerald-400/15 text-emerald-300 shadow-[0_0_16px_rgba(52,211,153,0.22)]"
                    : "border-[#00F0FF]/35 bg-[#00F0FF]/10 text-[#00F0FF]"
              }`}
            >
              {isLive ? (
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                </span>
              ) : (
                <Satellite className="h-3.5 w-3.5" />
              )}
              {error
                ? "OFFLINE"
                : isLive
                  ? `LIVE${liveLap !== null ? ` • L${liveLap}${liveTotalLaps ? `/${liveTotalLaps}` : ""}` : ""}`
                  : wsStatus === "error"
                    ? "STREAM ERR"
                    : "CONNECTING"}
            </div>
          </div>
        </header>

        {(error || wsError) && (
          <div className="flex items-center gap-2.5 rounded-xl border border-rose-500/40 bg-rose-950/35 px-4 py-3 font-mono text-xs text-rose-200">
            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
            <span>
              {error
                ? `Backend connection error (${API_BASE_URL}): ${error}`
                : wsError}
            </span>
          </div>
        )}

        {/* Workspace Tab Switcher & Telemetry Source Controls */}
        <nav
          aria-label="Pitwall Workspace Views"
          className="glass-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl px-3 py-2"
        >
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("command")}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider transition ${
                activeTab === "command"
                  ? "border border-[#00F0FF]/50 bg-[#00F0FF]/15 text-[#00F0FF] shadow-[0_0_16px_rgba(0,240,255,0.18)]"
                  : "border border-transparent text-slate-400 hover:bg-white/5 hover:text-slate-200"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Command Center
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("charts")}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider transition ${
                activeTab === "charts"
                  ? "border border-[#FFB800]/55 bg-[#FFB800]/15 text-[#FFB800] shadow-[0_0_16px_rgba(255,184,0,0.18)]"
                  : "border border-transparent text-slate-400 hover:bg-white/5 hover:text-slate-200"
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              Telemetry Charts
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("simulator")}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider transition ${
                activeTab === "simulator"
                  ? "border border-emerald-400/55 bg-emerald-400/15 text-emerald-300 shadow-[0_0_16px_rgba(52,211,153,0.18)]"
                  : "border border-transparent text-slate-400 hover:bg-white/5 hover:text-slate-200"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Strategy Simulator
            </button>
          </div>

          {/* Source Toggle & Live Playback Strip */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-white/10 bg-[#07090E]/85 p-0.5 font-mono text-[11px]">
              <button
                type="button"
                onClick={() => handleSourceSwitch("replay")}
                className={`rounded-lg px-3 py-1.5 transition ${
                  source === "replay"
                    ? "bg-[#00F0FF]/15 font-semibold text-[#00F0FF] shadow-[inset_0_0_0_1px_rgba(0,240,255,0.4)]"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Bahrain Replay
              </button>
              <button
                type="button"
                onClick={() => handleSourceSwitch("openf1")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  source === "openf1"
                    ? "bg-emerald-400/15 font-semibold text-emerald-300 shadow-[inset_0_0_0_1px_rgba(52,211,153,0.45)]"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Radio className="h-3 w-3" />
                Live OpenF1
              </button>
            </div>

            {source === "replay" && (
              <div className="flex items-center gap-1 font-mono text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    const next = !streamPaused;
                    setStreamPaused(next);
                    sendStreamCommand({ action: next ? "pause" : "resume" });
                  }}
                  title={streamPaused ? "Resume stream" : "Pause stream"}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 transition hover:border-[#00F0FF]/50 hover:text-[#00F0FF]"
                >
                  {streamPaused ? (
                    <Play className="h-3.5 w-3.5" />
                  ) : (
                    <Pause className="h-3.5 w-3.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setStreamPaused(false);
                    sendStreamCommand({ action: "restart" });
                  }}
                  title="Restart replay from Lap 1"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 transition hover:border-[#00F0FF]/50 hover:text-[#00F0FF]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const nextSpeed =
                      streamSpeed === 1 ? 2 : streamSpeed === 2 ? 4 : 1;
                    setStreamSpeed(nextSpeed);
                    sendStreamCommand({ action: "set_speed", speed: nextSpeed });
                  }}
                  title="Cycle playback speed"
                  className="h-8 rounded-lg border border-[#FFB800]/35 bg-[#FFB800]/10 px-2.5 tabular-nums text-[#FFB800] transition hover:bg-[#FFB800]/20"
                >
                  {streamSpeed}x
                </button>
              </div>
            )}
          </div>
        </nav>

        {/* Main Workspace Content */}
        {activeTab === "command" ? (
          <main className="grid grid-cols-1 gap-4 xl:h-[calc(100vh-196px)] xl:min-h-[620px] xl:grid-cols-12">
            {/* Left: Live Telemetry Timing Tower */}
            <div className="xl:col-span-4 xl:h-full xl:min-h-0">
              <TimingTower
                entries={entries}
                selectedEntryId={selectedEntryId}
                onSelectEntry={(entry) => setSelectedEntryId(entry.race_entry_id)}
                loading={loading}
                isLive={isLive}
                liveLap={liveLap}
                totalLaps={liveTotalLaps}
              />
            </div>

            {/* Center: 3D Circuit Digital Twin */}
            <div className="xl:col-span-4 xl:h-full xl:min-h-0">
              <CircuitDigitalTwin
                circuitName={activeCircuitName}
                circuitCountry={activeCircuitCountry}
                entries={entries}
                selectedEntryId={selectedEntryId}
                onSelectEntry={(entry) => setSelectedEntryId(entry.race_entry_id)}
                isLive={isLive}
                liveLap={liveLap}
                totalLaps={liveTotalLaps}
              />
            </div>

            {/* Right: AI Race Engineer Tactical Comms */}
            <div className="xl:col-span-4 xl:h-full xl:min-h-0">
              <AiCommsPanel
                apiBaseUrl={API_BASE_URL}
                raceId={selectedRaceId}
                raceName={activeRaceName}
                selectedEntry={selectedEntry}
              />
            </div>
          </main>
        ) : activeTab === "charts" ? (
          <main className="w-full">
            <TelemetryChartsPanel
              apiBaseUrl={API_BASE_URL}
              raceId={selectedRaceId}
              raceName={activeRaceName}
              entries={entries}
              isLive={isLive}
              liveLap={liveLap}
              totalLaps={liveTotalLaps}
            />
          </main>
        ) : (
          <main className="w-full">
            <StrategySimulatorPanel
              apiBaseUrl={API_BASE_URL}
              raceId={selectedRaceId}
              raceName={activeRaceName}
              totalLaps={telemetry?.race.laps ?? liveTotalLaps ?? 57}
              entries={telemetry?.entries ?? entries}
              defaultEntryId={selectedEntryId}
            />
          </main>
        )}
      </div>
    </div>
  );
}
