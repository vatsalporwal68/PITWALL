"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  Clock,
  Disc3,
  Layers,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatLapTime, getTyreBadgeStyle } from "@/lib/formatters";
import type {
  DriverChartProfile,
  RaceTelemetryChartsResponse,
  TelemetryEntry,
} from "@/types/telemetry";

interface TelemetryChartsPanelProps {
  apiBaseUrl: string;
  raceId: number | null;
  raceName: string;
  entries: TelemetryEntry[];
  isLive?: boolean;
  liveLap?: number | null;
  totalLaps?: number | null;
}

const DRIVER_A_COLOR = "#00F0FF";
const DRIVER_B_COLOR = "#FFB800";

function formatDelta(seconds: number | null): string {
  if (seconds === null || Number.isNaN(seconds)) return "--";
  const sign = seconds > 0 ? "+" : "";
  return `${sign}${seconds.toFixed(3)}s`;
}

function getShortName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  return parts[parts.length - 1]?.toUpperCase() ?? fullName.toUpperCase();
}

function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

interface CustomTooltipPayloadItem {
  name?: string | number;
  value?: number | string | null;
  color?: string;
  dataKey?: string | number;
  payload?: Record<string, unknown>;
}

interface HudTooltipProps {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
  label?: string | number;
  labelPrefix?: string;
  unit?: string;
  isLapTime?: boolean;
}

function HudTooltip({
  active,
  payload,
  label,
  labelPrefix = "Lap",
  unit = "s",
  isLapTime = false,
}: HudTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div className="rounded-xl border border-[#00F0FF]/30 bg-[#07090E]/95 px-3 py-2.5 font-mono text-[11px] tabular-nums shadow-[0_12px_32px_rgba(0,0,0,0.75)] backdrop-blur-md">
      <div className="mb-1.5 border-b border-white/10 pb-1 text-[10px] font-semibold uppercase tracking-widest text-slate-300">
        {labelPrefix} {label}
      </div>
      <div className="space-y-1">
        {payload.map((item, idx) => {
          const val =
            typeof item.value === "number" ? item.value : Number(item.value);
          const hasNum = item.value !== null && item.value !== undefined && !Number.isNaN(val);
          const formatted = !hasNum
            ? "--"
            : isLapTime
              ? formatLapTime(val)
              : `${val.toFixed(3)}${unit}`;
          return (
            <div
              key={`${String(item.dataKey ?? idx)}-${idx}`}
              className="flex items-center justify-between gap-4"
            >
              <span className="flex items-center gap-1.5 text-slate-300">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: item.color ?? DRIVER_A_COLOR }}
                />
                {String(item.name ?? "")}
              </span>
              <span className="font-semibold text-white">{formatted}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function StintSummaryCard({
  profile,
  accentColor,
}: {
  profile: DriverChartProfile;
  accentColor: string;
}) {
  return (
    <div className="rounded-xl border border-white/10 bg-[#0A0F1A]/85 p-3">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className="h-2.5 w-2.5 rounded-full"
            style={{
              backgroundColor: accentColor,
              boxShadow: `0 0 10px ${accentColor}`,
            }}
          />
          <span className="font-mono text-xs font-bold tracking-wider text-white">
            #{profile.driver_number} {profile.driver_name}
          </span>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
          {profile.team}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {profile.stints.map((stint, idx) => {
          const badge = getTyreBadgeStyle(stint.compound);
          const deg = stint.degradation_sec_per_lap;
          return (
            <div
              key={stint.stint_id}
              className="rounded-lg border border-white/[0.08] bg-[#07090E]/80 p-2.5 font-mono text-[11px] tabular-nums"
            >
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[10px] text-slate-400">
                  STINT {idx + 1} • L{stint.start_lap}-{stint.end_lap ?? "FIN"}
                </span>
                <span
                  className={`rounded-full border px-1.5 py-0.5 text-[9px] font-bold ${badge.bg} ${badge.ring} ${badge.text}`}
                >
                  {badge.label}
                </span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-[10px] text-slate-400">AVG</span>
                <span className="font-semibold text-white">
                  {formatLapTime(stint.average_lap_time)}
                </span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-[10px] text-slate-400">DEG</span>
                <span
                  className={
                    deg !== null && deg > 0.08
                      ? "font-semibold text-rose-400"
                      : "font-semibold text-[#00F0FF]"
                  }
                >
                  {deg !== null ? `${deg >= 0 ? "+" : ""}${deg.toFixed(3)}s/L` : "--"}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function TelemetryChartsPanel({
  apiBaseUrl,
  raceId,
  raceName,
  entries,
  isLive = false,
  liveLap = null,
  totalLaps = null,
}: TelemetryChartsPanelProps) {
  const [selectedEntryAId, setSelectedEntryAId] = useState<number | null>(null);
  const [selectedEntryBId, setSelectedEntryBId] = useState<number | null>(null);
  const [chartsData, setChartsData] =
    useState<RaceTelemetryChartsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cleanPaceOnly, setCleanPaceOnly] = useState(true);
  const [sectorMode, setSectorMode] = useState<"best" | "avg">("best");

  // Derive valid driver IDs from user selection or active race defaults
  const entryAId = useMemo(() => {
    if (entries.length === 0) return null;
    if (
      selectedEntryAId !== null &&
      entries.some((e) => e.race_entry_id === selectedEntryAId)
    ) {
      return selectedEntryAId;
    }
    return entries[0].race_entry_id;
  }, [entries, selectedEntryAId]);

  const entryBId = useMemo(() => {
    if (entries.length === 0) return null;
    if (
      selectedEntryBId !== null &&
      entries.some((e) => e.race_entry_id === selectedEntryBId)
    ) {
      return selectedEntryBId;
    }
    return entries.length > 1
      ? entries[1].race_entry_id
      : entries[0].race_entry_id;
  }, [entries, selectedEntryBId]);

  // Fetch telemetry chart dataset whenever race or driver pair changes
  useEffect(() => {
    if (raceId === null || entryAId === null || entryBId === null) {
      return;
    }

    const controller = new AbortController();
    async function loadCharts() {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          entry_a: String(entryAId),
          entry_b: String(entryBId),
        });
        const res = await fetch(
          `${apiBaseUrl}/races/${raceId}/telemetry/charts?${params.toString()}`,
          { signal: controller.signal }
        );
        if (!res.ok) {
          throw new Error(`Failed to load telemetry charts (HTTP ${res.status})`);
        }
        const payload = (await res.json()) as RaceTelemetryChartsResponse;
        setChartsData(payload);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load race telemetry charts"
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadCharts();
    return () => controller.abort();
  }, [apiBaseUrl, raceId, entryAId, entryBId]);

  const driverA = chartsData?.driver_a ?? null;
  const driverB = chartsData?.driver_b ?? null;
  const driverALabel = driverA ? getShortName(driverA.driver_name) : "DRIVER 1";
  const driverBLabel = driverB ? getShortName(driverB.driver_name) : "DRIVER 2";

  const paceChartData = useMemo(() => {
    if (!chartsData) return [];
    const deltas = chartsData.comparison.per_lap_deltas;
    if (deltas.length === 0) return [];

    const allTimes = deltas.flatMap((d) => [
      d.driver_a_lap_time,
      d.driver_b_lap_time,
    ]);
    const median = computeMedian(allTimes);
    const cutoff = median !== null ? median + 6.5 : Number.POSITIVE_INFINITY;

    return deltas
      .filter(
        (d) =>
          !cleanPaceOnly ||
          (d.driver_a_lap_time <= cutoff && d.driver_b_lap_time <= cutoff)
      )
      .map((d) => ({
        lap: d.lap_number,
        [driverALabel]: d.driver_a_lap_time,
        [driverBLabel]: d.driver_b_lap_time,
        delta: d.lap_delta_a_minus_b,
        cumulativeDelta: d.cumulative_delta_a_minus_b,
      }));
  }, [chartsData, cleanPaceOnly, driverALabel, driverBLabel]);

  const paceYDomain = useMemo<[number | "auto", number | "auto"]>(() => {
    if (paceChartData.length === 0) return ["auto", "auto"];
    const vals: number[] = [];
    for (const row of paceChartData) {
      const va = row[driverALabel];
      const vb = row[driverBLabel];
      if (typeof va === "number") vals.push(va);
      if (typeof vb === "number") vals.push(vb);
    }
    if (vals.length === 0) return ["auto", "auto"];
    const minVal = Math.min(...vals);
    const maxVal = Math.max(...vals);
    return [Math.floor(minVal - 0.5), Math.ceil(maxVal + 0.5)];
  }, [paceChartData, driverALabel, driverBLabel]);

  const degradationData = useMemo(() => {
    if (!driverA && !driverB) return [];

    const allTimes = [
      ...(driverA?.laps.map((l) => l.lap_time) ?? []),
      ...(driverB?.laps.map((l) => l.lap_time) ?? []),
    ];
    const median = computeMedian(allTimes);
    const cutoff = median !== null ? median + 6.5 : Number.POSITIVE_INFINITY;

    // Average lap time by tyre age for each driver across clean laps
    const groupByAge = (profile: DriverChartProfile | null) => {
      const map = new Map<number, number[]>();
      if (!profile) return map;
      for (const lap of profile.laps) {
        if (lap.tyre_age <= 0) continue;
        if (cleanPaceOnly && lap.lap_time > cutoff) continue;
        const arr = map.get(lap.tyre_age) ?? [];
        arr.push(lap.lap_time);
        map.set(lap.tyre_age, arr);
      }
      return map;
    };

    const mapA = groupByAge(driverA);
    const mapB = groupByAge(driverB);
    const ages = Array.from(new Set([...mapA.keys(), ...mapB.keys()])).sort(
      (a, b) => a - b
    );

    return ages.map((age) => {
      const aVals = mapA.get(age);
      const bVals = mapB.get(age);
      return {
        tyreAge: age,
        [driverALabel]:
          aVals && aVals.length > 0
            ? Number((aVals.reduce((s, v) => s + v, 0) / aVals.length).toFixed(3))
            : null,
        [driverBLabel]:
          bVals && bVals.length > 0
            ? Number((bVals.reduce((s, v) => s + v, 0) / bVals.length).toFixed(3))
            : null,
      };
    });
  }, [driverA, driverB, cleanPaceOnly, driverALabel, driverBLabel]);

  const degYDomain = useMemo<[number | "auto", number | "auto"]>(() => {
    const vals: number[] = [];
    for (const row of degradationData) {
      const va = row[driverALabel];
      const vb = row[driverBLabel];
      if (typeof va === "number") vals.push(va);
      if (typeof vb === "number") vals.push(vb);
    }
    if (vals.length === 0) return ["auto", "auto"];
    return [Math.floor(Math.min(...vals) - 0.5), Math.ceil(Math.max(...vals) + 0.5)];
  }, [degradationData, driverALabel, driverBLabel]);

  const sectorChartData = useMemo(() => {
    if (!driverA || !driverB) return [];
    const srcA = sectorMode === "best" ? driverA.best_sectors : driverA.average_sectors;
    const srcB = sectorMode === "best" ? driverB.best_sectors : driverB.average_sectors;
    const deltas =
      sectorMode === "best"
        ? chartsData?.comparison.best_sector_deltas_a_minus_b
        : chartsData?.comparison.average_sector_deltas_a_minus_b;

    return [
      {
        sector: "Sector 1",
        key: "s1",
        [driverALabel]: srcA.s1,
        [driverBLabel]: srcB.s1,
        delta: deltas?.s1 ?? null,
      },
      {
        sector: "Sector 2",
        key: "s2",
        [driverALabel]: srcA.s2,
        [driverBLabel]: srcB.s2,
        delta: deltas?.s2 ?? null,
      },
      {
        sector: "Sector 3",
        key: "s3",
        [driverALabel]: srcA.s3,
        [driverBLabel]: srcB.s3,
        delta: deltas?.s3 ?? null,
      },
    ];
  }, [chartsData, driverA, driverB, sectorMode, driverALabel, driverBLabel]);

  const sectorYDomain = useMemo<[number | "auto", number | "auto"]>(() => {
    const vals: number[] = [];
    for (const row of sectorChartData) {
      const va = row[driverALabel];
      const vb = row[driverBLabel];
      if (typeof va === "number") vals.push(va);
      if (typeof vb === "number") vals.push(vb);
    }
    if (vals.length === 0) return ["auto", "auto"];
    return [Math.floor(Math.min(...vals) - 1), Math.ceil(Math.max(...vals) + 0.5)];
  }, [sectorChartData, driverALabel, driverBLabel]);

  const pitLapMarkers = useMemo(() => {
    if (!driverA) return [];
    return driverA.stints
      .filter((s) => s.start_lap > 1)
      .map((s) => ({ lap: s.start_lap, compound: s.compound }));
  }, [driverA]);

  const summaryStats = useMemo(() => {
    const bestA =
      driverA && driverA.laps.length > 0
        ? Math.min(...driverA.laps.map((l) => l.lap_time))
        : null;
    const bestB =
      driverB && driverB.laps.length > 0
        ? Math.min(...driverB.laps.map((l) => l.lap_time))
        : null;
    const deltas = chartsData?.comparison.per_lap_deltas ?? [];
    const totalDelta =
      deltas.length > 0 ? deltas[deltas.length - 1].cumulative_delta_a_minus_b : null;
    const aFasterLaps = deltas.filter((d) => d.lap_delta_a_minus_b < 0).length;
    const bFasterLaps = deltas.filter((d) => d.lap_delta_a_minus_b > 0).length;
    return { bestA, bestB, totalDelta, aFasterLaps, bFasterLaps };
  }, [chartsData, driverA, driverB]);

  function swapDrivers() {
    setSelectedEntryAId(entryBId);
    setSelectedEntryBId(entryAId);
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Telemetry Comparison Control Bar */}
      <section className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <div className="mb-1 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-[#00F0FF]">
              <span className="h-2 w-2 rounded-full bg-[#00F0FF] shadow-[0_0_8px_#00F0FF]" />
              Driver 1
            </div>
            <select
              aria-label="Select Driver 1"
              value={entryAId ?? ""}
              onChange={(e) => setSelectedEntryAId(Number(e.target.value))}
              className="min-w-[200px] rounded-xl border border-[#00F0FF]/40 bg-[#0A0F1A] px-3 py-2 font-mono text-xs text-white focus:border-[#00F0FF] focus:outline-none"
            >
              {entries.map((entry) => (
                <option key={entry.race_entry_id} value={entry.race_entry_id}>
                  P{entry.finishing_position ?? "--"} • #{entry.driver_number}{" "}
                  {entry.driver_name}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={swapDrivers}
            title="Swap drivers"
            className="mt-4 inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-slate-300 transition hover:border-[#00F0FF]/60 hover:text-[#00F0FF]"
          >
            <ArrowLeftRight className="h-4 w-4" />
          </button>

          <div>
            <div className="mb-1 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-[#FFB800]">
              <span className="h-2 w-2 rounded-full bg-[#FFB800] shadow-[0_0_8px_#FFB800]" />
              Driver 2
            </div>
            <select
              aria-label="Select Driver 2"
              value={entryBId ?? ""}
              onChange={(e) => setSelectedEntryBId(Number(e.target.value))}
              className="min-w-[200px] rounded-xl border border-[#FFB800]/40 bg-[#0A0F1A] px-3 py-2 font-mono text-xs text-white focus:border-[#FFB800] focus:outline-none"
            >
              {entries.map((entry) => (
                <option key={entry.race_entry_id} value={entry.race_entry_id}>
                  P{entry.finishing_position ?? "--"} • #{entry.driver_number}{" "}
                  {entry.driver_name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-xl border border-white/10 bg-[#07090E]/80 p-1 font-mono text-[11px]">
            <button
              type="button"
              onClick={() => setCleanPaceOnly(true)}
              className={`rounded-lg px-3 py-1.5 transition ${
                cleanPaceOnly
                  ? "bg-[#00F0FF]/15 font-semibold text-[#00F0FF] shadow-[inset_0_0_0_1px_rgba(0,240,255,0.4)]"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              CLEAN PACE
            </button>
            <button
              type="button"
              onClick={() => setCleanPaceOnly(false)}
              className={`rounded-lg px-3 py-1.5 transition ${
                !cleanPaceOnly
                  ? "bg-[#FFB800]/15 font-semibold text-[#FFB800] shadow-[inset_0_0_0_1px_rgba(255,184,0,0.4)]"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              ALL LAPS
            </button>
          </div>

          <span className="rounded-xl border border-white/10 bg-[#0A0F1A]/90 px-3 py-2 font-mono text-[11px] uppercase tracking-wider text-slate-300">
            {raceName || "SELECT RACE"}
          </span>

          {isLive && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/45 bg-emerald-400/12 px-3 py-1.5 font-mono text-[11px] font-semibold text-emerald-300">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              </span>
              LIVE{liveLap !== null ? ` L${liveLap}${totalLaps ? `/${totalLaps}` : ""}` : ""}
            </span>
          )}
        </div>
      </section>

      {error && (
        <div className="flex items-center gap-2.5 rounded-xl border border-rose-500/40 bg-rose-950/35 px-4 py-3 font-mono text-xs text-rose-200">
          <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Comparison KPI Strip */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="glass-panel rounded-2xl px-4 py-3 font-mono tabular-nums">
          <div className="mb-1 flex items-center gap-1.5 text-[10px] uppercase tracking-widest text-slate-400">
            <Clock className="h-3 w-3 text-[#00F0FF]" />
            {driverALabel} Best Lap
          </div>
          <div className="text-lg font-bold text-[#00F0FF]">
            {formatLapTime(summaryStats.bestA)}
          </div>
        </div>

        <div className="glass-panel rounded-2xl px-4 py-3 font-mono tabular-nums">
          <div className="mb-1 flex items-center gap-1.5 text-[10px] uppercase tracking-widest text-slate-400">
            <Clock className="h-3 w-3 text-[#FFB800]" />
            {driverBLabel} Best Lap
          </div>
          <div className="text-lg font-bold text-[#FFB800]">
            {formatLapTime(summaryStats.bestB)}
          </div>
        </div>

        <div className="glass-panel rounded-2xl px-4 py-3 font-mono tabular-nums">
          <div className="mb-1 flex items-center gap-1.5 text-[10px] uppercase tracking-widest text-slate-400">
            <TrendingUp className="h-3 w-3 text-[#00F0FF]" />
            Cumulative Delta ({driverALabel} − {driverBLabel})
          </div>
          <div
            className={`text-lg font-bold ${
              summaryStats.totalDelta !== null && summaryStats.totalDelta <= 0
                ? "text-[#00F0FF]"
                : "text-[#FFB800]"
            }`}
          >
            {formatDelta(summaryStats.totalDelta)}
          </div>
        </div>

        <div className="glass-panel rounded-2xl px-4 py-3 font-mono tabular-nums">
          <div className="mb-1 flex items-center gap-1.5 text-[10px] uppercase tracking-widest text-slate-400">
            <Layers className="h-3 w-3 text-[#FFB800]" />
            Faster Laps Split
          </div>
          <div className="flex items-baseline gap-2 text-lg font-bold">
            <span className="text-[#00F0FF]">{summaryStats.aFasterLaps}L</span>
            <span className="text-xs text-slate-500">vs</span>
            <span className="text-[#FFB800]">{summaryStats.bFasterLaps}L</span>
          </div>
        </div>
      </section>

      {loading && !chartsData ? (
        <div className="glass-panel flex h-[360px] items-center justify-center rounded-2xl font-mono text-xs text-[#00F0FF]">
          <span className="animate-pulse">
            LOADING LAP-BY-LAP TELEMETRY &amp; SECTOR SPLITS...
          </span>
        </div>
      ) : (
        <>
          {/* Chart 1: Full-Width Lap-by-Lap Pace */}
          <section className="glass-panel rounded-2xl p-4 lg:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Activity className="h-4 w-4 text-[#00F0FF]" />
                <div>
                  <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-[#00F0FF]">
                    Lap-by-Lap Pace Comparison
                  </h2>
                  <p className="font-mono text-[11px] text-slate-400">
                    {driverALabel} vs {driverBLabel} • Dashed vertical lines mark{" "}
                    {driverALabel} pit transitions
                  </p>
                </div>
              </div>
              {loading && (
                <span className="font-mono text-[10px] uppercase tracking-widest text-[#FFB800]">
                  Updating...
                </span>
              )}
            </div>

            <div className="h-[320px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <LineChart
                  data={paceChartData}
                  margin={{ top: 10, right: 20, left: 6, bottom: 8 }}
                >
                  <CartesianGrid
                    stroke="rgba(255,255,255,0.07)"
                    strokeDasharray="3 3"
                  />
                  <XAxis
                    dataKey="lap"
                    stroke="#64748B"
                    tick={{ fill: "#94A3B8", fontSize: 11, fontFamily: "monospace" }}
                    label={{
                      value: "LAP NUMBER",
                      position: "insideBottom",
                      offset: -4,
                      fill: "#64748B",
                      fontSize: 10,
                      fontFamily: "monospace",
                    }}
                  />
                  <YAxis
                    domain={paceYDomain}
                    stroke="#64748B"
                    tick={{ fill: "#94A3B8", fontSize: 11, fontFamily: "monospace" }}
                    tickFormatter={(v: number) => `${v.toFixed(0)}s`}
                    width={52}
                  />
                  <Tooltip content={<HudTooltip isLapTime labelPrefix="Lap" />} />
                  <Legend
                    wrapperStyle={{
                      fontFamily: "monospace",
                      fontSize: "11px",
                      paddingTop: "8px",
                    }}
                  />
                  {pitLapMarkers.map((marker) => (
                    <ReferenceLine
                      key={`pit-${marker.lap}`}
                      x={marker.lap}
                      stroke="rgba(0,240,255,0.35)"
                      strokeDasharray="4 4"
                      label={{
                        value: `PIT L${marker.lap}`,
                        position: "top",
                        fill: "#00F0FF",
                        fontSize: 9,
                        fontFamily: "monospace",
                      }}
                    />
                  ))}
                  {isLive && liveLap !== null && (
                    <ReferenceLine
                      x={liveLap}
                      stroke="#34D399"
                      strokeWidth={2}
                      label={{
                        value: `LIVE L${liveLap}`,
                        position: "top",
                        fill: "#34D399",
                        fontSize: 10,
                        fontFamily: "monospace",
                      }}
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey={driverALabel}
                    stroke={DRIVER_A_COLOR}
                    strokeWidth={2.2}
                    dot={false}
                    activeDot={{ r: 5, fill: DRIVER_A_COLOR, stroke: "#07090E" }}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey={driverBLabel}
                    stroke={DRIVER_B_COLOR}
                    strokeWidth={2.2}
                    dot={false}
                    activeDot={{ r: 5, fill: DRIVER_B_COLOR, stroke: "#07090E" }}
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Row 2: Lap Delta + Sector Splits */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {/* Chart 2: Per-Lap Delta */}
            <section className="glass-panel rounded-2xl p-4 lg:p-5">
              <div className="mb-4 flex items-center gap-2.5">
                <TrendingUp className="h-4 w-4 text-[#FFB800]" />
                <div>
                  <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-[#FFB800]">
                    Lap-Time Delta ({driverALabel} − {driverBLabel})
                  </h2>
                  <p className="font-mono text-[11px] text-slate-400">
                    Below 0s = {driverALabel} faster (cyan) • Above 0s ={" "}
                    {driverBLabel} faster (amber)
                  </p>
                </div>
              </div>

              <div className="h-[290px] w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <BarChart
                    data={paceChartData}
                    margin={{ top: 10, right: 16, left: 6, bottom: 8 }}
                  >
                    <CartesianGrid
                      stroke="rgba(255,255,255,0.07)"
                      strokeDasharray="3 3"
                    />
                    <XAxis
                      dataKey="lap"
                      stroke="#64748B"
                      tick={{ fill: "#94A3B8", fontSize: 11, fontFamily: "monospace" }}
                    />
                    <YAxis
                      stroke="#64748B"
                      tick={{ fill: "#94A3B8", fontSize: 11, fontFamily: "monospace" }}
                      tickFormatter={(v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1)}s`}
                      width={54}
                    />
                    <ReferenceLine y={0} stroke="rgba(255,255,255,0.35)" />
                    <Tooltip content={<HudTooltip labelPrefix="Lap" unit="s" />} />
                    <Bar
                      dataKey="delta"
                      name={`${driverALabel} − ${driverBLabel}`}
                      radius={[3, 3, 0, 0]}
                    >
                      {paceChartData.map((entry, idx) => (
                        <Cell
                          key={`delta-${idx}`}
                          fill={entry.delta <= 0 ? DRIVER_A_COLOR : DRIVER_B_COLOR}
                          fillOpacity={0.85}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Chart 3: Sector Splits */}
            <section className="glass-panel flex flex-col rounded-2xl p-4 lg:p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <BarChart3 className="h-4 w-4 text-[#00F0FF]" />
                  <div>
                    <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-[#00F0FF]">
                      Sector Splits Comparison
                    </h2>
                    <p className="font-mono text-[11px] text-slate-400">
                      {sectorMode === "best"
                        ? "Personal best sector times"
                        : "Average race sector times"}
                    </p>
                  </div>
                </div>

                <div className="inline-flex rounded-lg border border-white/10 bg-[#07090E]/80 p-0.5 font-mono text-[10px]">
                  <button
                    type="button"
                    onClick={() => setSectorMode("best")}
                    className={`rounded-md px-2.5 py-1 transition ${
                      sectorMode === "best"
                        ? "bg-[#00F0FF]/15 font-semibold text-[#00F0FF]"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    BEST
                  </button>
                  <button
                    type="button"
                    onClick={() => setSectorMode("avg")}
                    className={`rounded-md px-2.5 py-1 transition ${
                      sectorMode === "avg"
                        ? "bg-[#FFB800]/15 font-semibold text-[#FFB800]"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    AVG
                  </button>
                </div>
              </div>

              <div className="h-[220px] w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <BarChart
                    data={sectorChartData}
                    margin={{ top: 8, right: 16, left: 6, bottom: 4 }}
                  >
                    <CartesianGrid
                      stroke="rgba(255,255,255,0.07)"
                      strokeDasharray="3 3"
                    />
                    <XAxis
                      dataKey="sector"
                      stroke="#64748B"
                      tick={{ fill: "#CBD5E1", fontSize: 11, fontFamily: "monospace" }}
                    />
                    <YAxis
                      domain={sectorYDomain}
                      stroke="#64748B"
                      tick={{ fill: "#94A3B8", fontSize: 11, fontFamily: "monospace" }}
                      tickFormatter={(v: number) => `${v.toFixed(1)}s`}
                      width={52}
                    />
                    <Tooltip content={<HudTooltip labelPrefix="" unit="s" />} />
                    <Legend wrapperStyle={{ fontFamily: "monospace", fontSize: "11px" }} />
                    <Bar
                      dataKey={driverALabel}
                      fill={DRIVER_A_COLOR}
                      fillOpacity={0.9}
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey={driverBLabel}
                      fill={DRIVER_B_COLOR}
                      fillOpacity={0.9}
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Exact Sector Readout Row */}
              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-white/10 pt-3 font-mono text-[11px] tabular-nums">
                {sectorChartData.map((row) => {
                  const delta = row.delta;
                  return (
                    <div
                      key={row.key}
                      className="rounded-lg border border-white/[0.08] bg-[#07090E]/80 px-2.5 py-2 text-center"
                    >
                      <div className="text-[10px] uppercase tracking-widest text-slate-400">
                        {row.sector}
                      </div>
                      <div
                        className={`mt-0.5 text-xs font-bold ${
                          delta !== null && delta <= 0
                            ? "text-[#00F0FF]"
                            : "text-[#FFB800]"
                        }`}
                      >
                        {formatDelta(delta)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Chart 4: Tyre Degradation Curve + Stint Summary Cards */}
          <section className="glass-panel rounded-2xl p-4 lg:p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <Disc3 className="h-4 w-4 text-[#FFB800]" />
              <div>
                <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-[#FFB800]">
                  Tyre Degradation Curve &amp; Stint Profiles
                </h2>
                <p className="font-mono text-[11px] text-slate-400">
                  Average clean lap time plotted against tyre age (laps on set)
                </p>
              </div>
            </div>

            <div className="mb-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
              {driverA && (
                <StintSummaryCard profile={driverA} accentColor={DRIVER_A_COLOR} />
              )}
              {driverB && (
                <StintSummaryCard profile={driverB} accentColor={DRIVER_B_COLOR} />
              )}
            </div>

            <div className="h-[290px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <LineChart
                  data={degradationData}
                  margin={{ top: 10, right: 20, left: 6, bottom: 8 }}
                >
                  <CartesianGrid
                    stroke="rgba(255,255,255,0.07)"
                    strokeDasharray="3 3"
                  />
                  <XAxis
                    dataKey="tyreAge"
                    stroke="#64748B"
                    tick={{ fill: "#94A3B8", fontSize: 11, fontFamily: "monospace" }}
                    label={{
                      value: "TYRE AGE (LAPS)",
                      position: "insideBottom",
                      offset: -4,
                      fill: "#64748B",
                      fontSize: 10,
                      fontFamily: "monospace",
                    }}
                  />
                  <YAxis
                    domain={degYDomain}
                    stroke="#64748B"
                    tick={{ fill: "#94A3B8", fontSize: 11, fontFamily: "monospace" }}
                    tickFormatter={(v: number) => `${v.toFixed(0)}s`}
                    width={52}
                  />
                  <Tooltip
                    content={<HudTooltip isLapTime labelPrefix="Tyre Age Lap" />}
                  />
                  <Legend
                    wrapperStyle={{
                      fontFamily: "monospace",
                      fontSize: "11px",
                      paddingTop: "8px",
                    }}
                  />
                  {isLive && liveLap !== null && (
                    <ReferenceLine
                      x={liveLap}
                      stroke="#34D399"
                      strokeWidth={2}
                      label={{
                        value: `LIVE L${liveLap}`,
                        position: "top",
                        fill: "#34D399",
                        fontSize: 10,
                        fontFamily: "monospace",
                      }}
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey={driverALabel}
                    stroke={DRIVER_A_COLOR}
                    strokeWidth={2.2}
                    dot={{ r: 3, fill: DRIVER_A_COLOR }}
                    activeDot={{ r: 5, fill: DRIVER_A_COLOR, stroke: "#07090E" }}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey={driverBLabel}
                    stroke={DRIVER_B_COLOR}
                    strokeWidth={2.2}
                    dot={{ r: 3, fill: DRIVER_B_COLOR }}
                    activeDot={{ r: 5, fill: DRIVER_B_COLOR, stroke: "#07090E" }}
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
