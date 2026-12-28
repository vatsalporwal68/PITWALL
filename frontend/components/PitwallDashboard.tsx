"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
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
import { CircuitCharacteristicsPanel } from "@/components/CircuitCharacteristicsPanel";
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
      <div className="glass-panel flex h-full min-h-[420px] items-center justify-center font-mono text-xs uppercase tracking-widest text-slate-300">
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

  const gpHeadline = activeRaceName
    .replace(/^\d{4}\s+/, "")
    .toUpperCase();

  return (
    <div className="hud-grid-bg min-h-screen bg-[#0A0B0D] text-[#F1F5F9]">
      <div className="mx-auto flex max-w-[1680px] flex-col gap-3 p-3 lg:p-4">
        {/* Official Pirelli / F1 Broadcast Header */}
        <header className="glass-panel flex flex-col overflow-hidden">
          <div className="h-[3px] w-full bg-[#E10600]" />
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3">
            {/* GP Display Headline */}
            <div className="flex items-center gap-4">
              <div className="border-r border-white/[0.14] pr-4">
                <div className="font-display text-2xl font-extrabold italic leading-none tracking-[0.06em] text-white">
                  {gpHeadline} <span className="text-[#E10600]">{"//"}</span>{" "}
                  <span className="text-slate-300">PREVIEW</span>
                </div>
                <div className="mt-1 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400">
                  <span className="text-[#FCD116]">PITWALL</span>
                  <span>•</span>
                  <span>{activeCircuitName}</span>
                </div>
              </div>

              {/* Compact Session KPIs */}
              <div className="hidden items-center gap-5 font-mono text-[11px] tabular-nums xl:flex">
                <div>
                  <div className="text-[9px] uppercase tracking-widest text-slate-500">
                    LEADER
                  </div>
                  <div className="font-bold text-white">
                    {leader
                      ? `P1 #${leader.driver_number} ${leader.driver_name.split(" ").pop()?.toUpperCase()}`
                      : "--"}
                  </div>
                </div>
                <div>
                  <div className="text-[9px] uppercase tracking-widest text-slate-500">
                    FASTEST LAP
                  </div>
                  <div className="font-bold text-[#FCD116]">
                    {formatLapTime(sessionBestLap)}
                  </div>
                </div>
                <div>
                  <div className="text-[9px] uppercase tracking-widest text-slate-500">
                    LAPS
                  </div>
                  <div className="font-bold text-white">
                    {telemetry?.race.laps ?? "--"}
                  </div>
                </div>
              </div>
            </div>

            {/* Right-side Race Selector, Sync, and Live Badge */}
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Select Race"
                value={selectedRaceId ?? ""}
                onChange={(e) => {
                  const nextId = Number(e.target.value);
                  if (nextId) void loadRacesAndTelemetry(nextId);
                }}
                className="border border-white/[0.16] bg-[#0A0B0D] px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider text-[#F1F5F9] focus:border-[#E10600] focus:outline-none"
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
                className="inline-flex items-center gap-1.5 border border-white/[0.16] bg-[#0A0B0D] px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider text-slate-200 transition hover:border-[#E10600] hover:text-white"
              >
                <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
                SYNC
              </button>

              <div
                className={`inline-flex items-center gap-1.5 border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-widest ${
                  error || wsStatus === "error"
                    ? "border-[#E10600] bg-[#E10600]/15 text-[#E10600]"
                    : isLive
                      ? "border-[#00D2BE] bg-[#00D2BE]/12 text-[#00D2BE]"
                      : "border-white/[0.16] bg-[#0A0B0D] text-slate-300"
                }`}
              >
                {isLive ? (
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#00D2BE] opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-[#00D2BE]" />
                  </span>
                ) : (
                  <Satellite className="h-3 w-3" />
                )}
                {error
                  ? "OFFLINE"
                  : isLive
                    ? `LIVE${liveLap !== null ? ` L${liveLap}${liveTotalLaps ? `/${liveTotalLaps}` : ""}` : ""}`
                    : wsStatus === "error"
                      ? "STREAM ERR"
                      : "CONNECTING"}
              </div>
            </div>
          </div>

          {/* Sleek Underline Tab Switcher + Source Toggle */}
          <nav
            aria-label="Pitwall Workspace Views"
            className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.14] bg-[#0A0B0D] px-4"
          >
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setActiveTab("command")}
                className={`relative inline-flex items-center gap-2 px-4 py-2.5 font-display text-sm font-bold italic uppercase tracking-[0.12em] transition ${
                  activeTab === "command"
                    ? "text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                Command Center
                {activeTab === "command" && (
                  <span className="absolute bottom-0 left-0 right-0 h-[3px] bg-[#E10600]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("charts")}
                className={`relative inline-flex items-center gap-2 px-4 py-2.5 font-display text-sm font-bold italic uppercase tracking-[0.12em] transition ${
                  activeTab === "charts"
                    ? "text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Activity className="h-3.5 w-3.5" />
                Telemetry Charts
                {activeTab === "charts" && (
                  <span className="absolute bottom-0 left-0 right-0 h-[3px] bg-[#FCD116]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("simulator")}
                className={`relative inline-flex items-center gap-2 px-4 py-2.5 font-display text-sm font-bold italic uppercase tracking-[0.12em] transition ${
                  activeTab === "simulator"
                    ? "text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Strategy Simulator
                {activeTab === "simulator" && (
                  <span className="absolute bottom-0 left-0 right-0 h-[3px] bg-[#F1F5F9]" />
                )}
              </button>
            </div>

            {/* Right-side Source Toggle & Replay Controls */}
            <div className="flex flex-wrap items-center gap-2 py-1.5">
              <div className="inline-flex border border-white/[0.14] bg-[#111316] font-mono text-[10px] uppercase tracking-wider">
                <button
                  type="button"
                  onClick={() => handleSourceSwitch("replay")}
                  className={`px-3 py-1 transition ${
                    source === "replay"
                      ? "bg-[#E10600] font-bold text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  Bahrain Replay
                </button>
                <button
                  type="button"
                  onClick={() => handleSourceSwitch("openf1")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 transition ${
                    source === "openf1"
                      ? "bg-[#00D2BE] font-bold text-[#0A0B0D]"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  <Radio className="h-3 w-3" />
                  Live OpenF1
                </button>
              </div>

              {source === "replay" && (
                <div className="flex items-center gap-1 font-mono text-[10px]">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !streamPaused;
                      setStreamPaused(next);
                      sendStreamCommand({ action: next ? "pause" : "resume" });
                    }}
                    title={streamPaused ? "Resume stream" : "Pause stream"}
                    className="inline-flex h-7 w-7 items-center justify-center border border-white/[0.14] bg-[#111316] text-slate-200 transition hover:border-[#E10600] hover:text-white"
                  >
                    {streamPaused ? (
                      <Play className="h-3 w-3" />
                    ) : (
                      <Pause className="h-3 w-3" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setStreamPaused(false);
                      sendStreamCommand({ action: "restart" });
                    }}
                    title="Restart replay from Lap 1"
                    className="inline-flex h-7 w-7 items-center justify-center border border-white/[0.14] bg-[#111316] text-slate-200 transition hover:border-[#E10600] hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" />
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
                    className="h-7 border border-[#FCD116]/50 bg-[#FCD116]/10 px-2 font-bold tabular-nums text-[#FCD116] transition hover:bg-[#FCD116]/20"
                  >
                    {streamSpeed}X
                  </button>
                </div>
              )}
            </div>
          </nav>
        </header>

        {(error || wsError) && (
          <div className="flex items-center gap-2.5 border border-[#E10600]/60 bg-[#E10600]/10 px-4 py-2.5 font-mono text-xs text-white">
            <ShieldAlert className="h-4 w-4 shrink-0 text-[#E10600]" />
            <span>
              {error
                ? `Backend connection error (${API_BASE_URL}): ${error}`
                : wsError}
            </span>
          </div>
        )}

        {/* Main Workspace Content */}
        {activeTab === "command" ? (
          <div className="flex flex-col gap-3">
            <CircuitCharacteristicsPanel
              circuitName={activeCircuitName}
              laps={telemetry?.race.laps ?? liveTotalLaps}
            />

            <main className="grid grid-cols-1 gap-3 xl:h-[calc(100vh-286px)] xl:min-h-[540px] xl:grid-cols-12">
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

              <div className="xl:col-span-4 xl:h-full xl:min-h-0">
                <AiCommsPanel
                  apiBaseUrl={API_BASE_URL}
                  raceId={selectedRaceId}
                  raceName={activeRaceName}
                  selectedEntry={selectedEntry}
                />
              </div>
            </main>
          </div>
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
