"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Clock,
  Disc3,
  Flag,
  Gauge,
  ShieldAlert,
  SlidersHorizontal,
  TrendingUp,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { TyreSidewallBadge } from "@/components/TyreSidewallBadge";
import { formatLapTime } from "@/lib/formatters";
import type {
  PitStopStrategyResponse,
  SimulatorCompound,
  TelemetryEntry,
} from "@/types/telemetry";

interface StrategySimulatorPanelProps {
  apiBaseUrl: string;
  raceId: number | null;
  raceName: string;
  totalLaps: number;
  entries: TelemetryEntry[];
  defaultEntryId: number | null;
}

const ACTUAL_COLOR = "#F1F5F9";
const SIMULATED_COLOR = "#E10600";

const COMPOUNDS: {
  id: SimulatorCompound;
  label: string;
  activeClass: string;
  dotColor: string;
}[] = [
  {
    id: "SOFT",
    label: "SOFT",
    activeClass: "border-[#E10600] bg-[#E10600]/15 text-[#E10600]",
    dotColor: "#E10600",
  },
  {
    id: "MEDIUM",
    label: "MEDIUM",
    activeClass: "border-[#FCD116] bg-[#FCD116]/15 text-[#FCD116]",
    dotColor: "#FCD116",
  },
  {
    id: "HARD",
    label: "HARD",
    activeClass: "border-[#F1F5F9] bg-white/12 text-white",
    dotColor: "#F1F5F9",
  },
];

function formatDelta(seconds: number | null): string {
  if (seconds === null || Number.isNaN(seconds)) return "--";
  const sign = seconds > 0 ? "+" : "";
  return `${sign}${seconds.toFixed(3)}s`;
}

function formatTotalTime(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = (seconds % 60).toFixed(2).padStart(5, "0");
  return hrs > 0
    ? `${hrs}:${String(mins).padStart(2, "0")}:${secs}`
    : `${mins}:${secs}`;
}

interface SimTooltipItem {
  name?: string | number;
  value?: number | string | null;
  color?: string;
  dataKey?: string | number;
}

function SimTooltip({
  active,
  payload,
  label,
  isDelta = false,
}: {
  active?: boolean;
  payload?: SimTooltipItem[];
  label?: string | number;
  isDelta?: boolean;
}) {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div className="border border-white/[0.16] border-l-2 border-l-[#E10600] bg-[#0A0B0D]/95 px-3 py-2 font-mono text-[11px] tabular-nums shadow-[0_12px_28px_rgba(0,0,0,0.85)]">
      <div className="mb-1.5 border-b border-white/[0.12] pb-1 text-[10px] font-semibold uppercase tracking-widest text-slate-300">
        Lap {label}
      </div>
      <div className="space-y-1">
        {payload.map((item, idx) => {
          const val =
            typeof item.value === "number" ? item.value : Number(item.value);
          const valid =
            item.value !== null && item.value !== undefined && !Number.isNaN(val);
          return (
            <div
              key={`${String(item.dataKey ?? idx)}-${idx}`}
              className="flex items-center justify-between gap-4"
            >
              <span className="flex items-center gap-1.5 text-slate-300">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: item.color ?? ACTUAL_COLOR }}
                />
                {String(item.name ?? "")}
              </span>
              <span className="font-semibold text-white">
                {!valid
                  ? "--"
                  : isDelta
                    ? formatDelta(val)
                    : formatLapTime(val)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function StrategySimulatorPanel({
  apiBaseUrl,
  raceId,
  raceName,
  totalLaps,
  entries,
  defaultEntryId,
}: StrategySimulatorPanelProps) {
  const maxPitLap = Math.max(2, (totalLaps > 2 ? totalLaps : 57) - 1);

  const [selectedEntryId, setSelectedEntryId] = useState<number | null>(null);
  const [pitLap, setPitLap] = useState<number>(Math.min(20, maxPitLap));
  const [pitLoss, setPitLoss] = useState<number>(22.0);
  const [compound, setCompound] = useState<SimulatorCompound>("MEDIUM");
  const [chartMode, setChartMode] = useState<"pace" | "delta">("pace");
  const [result, setResult] = useState<PitStopStrategyResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeEntryId = useMemo(() => {
    if (entries.length === 0) return null;
    if (
      selectedEntryId !== null &&
      entries.some((e) => e.race_entry_id === selectedEntryId)
    ) {
      return selectedEntryId;
    }
    if (
      defaultEntryId !== null &&
      entries.some((e) => e.race_entry_id === defaultEntryId)
    ) {
      return defaultEntryId;
    }
    return entries[0].race_entry_id;
  }, [entries, selectedEntryId, defaultEntryId]);

  const effectivePitLap = Math.max(2, Math.min(maxPitLap, pitLap));

  // Debounced simulation query against real MySQL degradation rates
  useEffect(() => {
    if (raceId === null || activeEntryId === null) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`${apiBaseUrl}/simulation/strategy`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            race_id: raceId,
            race_entry_id: activeEntryId,
            pit_lap: effectivePitLap,
            new_compound: compound,
            pit_loss_seconds: pitLoss,
          }),
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          throw new Error(
            errBody.detail || `Simulation failed (HTTP ${res.status})`
          );
        }
        const data = (await res.json()) as PitStopStrategyResponse;
        setResult(data);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(
          err instanceof Error ? err.message : "Strategy simulation unavailable"
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 160);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [apiBaseUrl, raceId, activeEntryId, effectivePitLap, compound, pitLoss]);

  const paceData = useMemo(() => {
    if (!result) return [];
    const vals = result.lap_comparison
      .filter((p) => !p.is_pit_lap && p.actual_lap_time !== null)
      .map((p) => p.actual_lap_time as number);
    const sorted = [...vals].sort((a, b) => a - b);
    const med = sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)] : 95;
    const cap = med + 5.5;

    return result.lap_comparison
      .filter((p) => !p.is_pit_lap && (p.actual_lap_time ?? 0) <= cap)
      .map((p) => ({
        lap: p.lap_number,
        Actual: p.actual_lap_time,
        Simulated: p.simulated_lap_time,
        delta: Number((p.simulated_cumulative - p.actual_cumulative).toFixed(3)),
      }));
  }, [result]);

  const deltaData = useMemo(() => {
    if (!result) return [];
    return result.lap_comparison.map((p) => ({
      lap: p.lap_number,
      Delta: Number((p.simulated_cumulative - p.actual_cumulative).toFixed(3)),
    }));
  }, [result]);

  const paceDomain = useMemo<[number | "auto", number | "auto"]>(() => {
    const vals: number[] = [];
    for (const row of paceData) {
      if (typeof row.Actual === "number") vals.push(row.Actual);
      if (typeof row.Simulated === "number") vals.push(row.Simulated);
    }
    if (vals.length === 0) return ["auto", "auto"];
    return [
      Math.floor(Math.min(...vals) - 0.5),
      Math.ceil(Math.max(...vals) + 0.5),
    ];
  }, [paceData]);

  const degRates = result?.compound_degradation_rates ?? {};
  const isGain = result !== null && result.total_time_delta <= 0;

  return (
    <div className="flex flex-col gap-4">
      {/* Top Grid: Interactive Controls + Predicted Rejoin Card */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Interactive Strategy Controls */}
        <section className="glass-panel flex flex-col gap-5 p-5 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <SlidersHorizontal className="h-4 w-4 text-[#E10600]" />
              <div>
                <h2 className="font-display text-sm font-bold italic uppercase tracking-[0.14em] text-white">
                  Pit-Stop Strategy <span className="text-[#E10600]">{"//"}</span> Controls
                </h2>
                <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                  {raceName} • Calibrated from MySQL tyre degradation slopes
                </p>
              </div>
            </div>

            <select
              aria-label="Select Driver for Strategy Simulation"
              value={activeEntryId ?? ""}
              onChange={(e) => setSelectedEntryId(Number(e.target.value))}
              className="min-w-[200px] border border-white/[0.18] bg-[#0A0B0D] px-3 py-2 font-mono text-xs text-white focus:border-[#E10600] focus:outline-none"
            >
              {entries.map((entry) => (
                <option key={entry.race_entry_id} value={entry.race_entry_id}>
                  P{entry.finishing_position ?? "--"} • #{entry.driver_number}{" "}
                  {entry.driver_name}
                </option>
              ))}
            </select>
          </div>

          {/* Sliders Row */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Pit-Stop Lap Slider */}
            <div className="border border-white/[0.14] bg-[#0A0B0D] p-4">
              <div className="mb-2.5 flex items-baseline justify-between font-mono">
                <label
                  htmlFor="pit-lap-slider"
                  className="text-[10px] uppercase tracking-widest text-slate-300"
                >
                  Pit-Stop Lap
                </label>
                <span className="font-display text-2xl font-extrabold italic tabular-nums text-[#E10600]">
                  L{effectivePitLap}
                  <span className="font-mono text-xs font-normal not-italic text-slate-500">
                    /{totalLaps || 57}
                  </span>
                </span>
              </div>
              <input
                id="pit-lap-slider"
                type="range"
                min={2}
                max={maxPitLap}
                step={1}
                value={effectivePitLap}
                onChange={(e) => setPitLap(Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer appearance-none bg-white/15 accent-[#E10600]"
              />
              <div className="mt-1.5 flex justify-between font-mono text-[9px] uppercase tracking-wider text-slate-500">
                <span>LAP 2 (UNDERCUT)</span>
                <span>LAP {maxPitLap}</span>
              </div>
            </div>

            {/* Pit Loss Slider */}
            <div className="border border-white/[0.14] bg-[#0A0B0D] p-4">
              <div className="mb-2.5 flex items-baseline justify-between font-mono">
                <label
                  htmlFor="pit-loss-slider"
                  className="text-[10px] uppercase tracking-widest text-slate-300"
                >
                  Pit-Lane Time Loss
                </label>
                <span className="font-display text-2xl font-extrabold italic tabular-nums text-[#FCD116]">
                  {pitLoss.toFixed(1)}S
                </span>
              </div>
              <input
                id="pit-loss-slider"
                type="range"
                min={16}
                max={30}
                step={0.5}
                value={pitLoss}
                onChange={(e) => setPitLoss(Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer appearance-none bg-white/15 accent-[#FCD116]"
              />
              <div className="mt-1.5 flex justify-between font-mono text-[9px] uppercase tracking-wider text-slate-500">
                <span>16.0s (VSC)</span>
                <span>22.0s STD</span>
                <span>30.0s</span>
              </div>
            </div>
          </div>

          {/* Compound Selector Buttons with Pirelli Sidewall Rings */}
          <div>
            <div className="mb-2 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-slate-400">
              <Disc3 className="h-3.5 w-3.5 text-[#E10600]" />
              Select New Pirelli Compound
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {COMPOUNDS.map((c) => {
                const active = compound === c.id;
                const deg = degRates[c.id];
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCompound(c.id)}
                    className={`flex flex-col items-center justify-center gap-1.5 border px-3 py-3 font-mono transition ${
                      active
                        ? c.activeClass
                        : "border-white/[0.14] bg-[#0A0B0D] text-slate-400 hover:border-white/35 hover:text-white"
                    }`}
                  >
                    <TyreSidewallBadge compound={c.id} size="md" />
                    <div className="font-display text-sm font-bold italic tracking-widest">
                      {c.label}
                    </div>
                    <div className="text-[10px] tabular-nums opacity-85">
                      {deg !== undefined ? `+${deg.toFixed(3)}s/L` : "DB slope"}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Predicted Rejoin Position & Traffic Card */}
        <section className="glass-panel flex flex-col justify-between gap-4 p-5 xl:col-span-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Flag className="h-4 w-4 text-[#FCD116]" />
              <div>
                <h2 className="font-display text-sm font-bold italic uppercase tracking-[0.14em] text-white">
                  Rejoin Window <span className="text-[#FCD116]">{"//"}</span> Traffic
                </h2>
                <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                  Track position exiting pit lane
                </p>
              </div>
            </div>
            {loading && (
              <span className="font-mono text-[10px] uppercase tracking-widest text-[#FCD116]">
                Simulating...
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 font-mono tabular-nums">
            <div className="border border-[#E10600]/60 bg-[#E10600]/10 p-3.5 text-center">
              <div className="text-[9px] uppercase tracking-widest text-slate-300">
                Rejoin Position
              </div>
              <div className="font-display mt-1 text-5xl font-extrabold italic text-white">
                P{result ? String(result.predicted_rejoin_position).padStart(2, "0") : "--"}
              </div>
              <div className="mt-1 text-[9px] uppercase tracking-wider text-slate-400">
                Pit Exit L{effectivePitLap}
              </div>
            </div>

            <div className="border border-white/[0.14] bg-[#0A0B0D] p-3.5 text-center">
              <div className="text-[9px] uppercase tracking-widest text-slate-400">
                Race Time Delta
              </div>
              <div
                className={`font-display mt-2 text-3xl font-extrabold italic ${
                  result === null
                    ? "text-slate-300"
                    : isGain
                      ? "text-[#00D2BE]"
                      : "text-[#FCD116]"
                }`}
              >
                {result ? formatDelta(result.total_time_delta) : "--"}
              </div>
              <div className="mt-1.5 text-[9px] uppercase tracking-wider text-slate-400">
                {result
                  ? `Proj P${result.projected_finish_position} vs P${result.actual_finish_position ?? "--"}`
                  : "Sim − Actual"}
              </div>
            </div>
          </div>

          {/* Traffic Ahead / Behind */}
          <div className="space-y-2 font-mono text-[11px] tabular-nums">
            <div className="flex items-center justify-between border border-white/[0.12] bg-[#0A0B0D] px-3.5 py-2.5">
              <span className="flex items-center gap-2 text-slate-400">
                <ArrowUp className="h-3.5 w-3.5 text-[#FCD116]" />
                <span>
                  AHEAD:{" "}
                  <strong className="text-white">
                    {result?.car_ahead
                      ? `P${result.car_ahead.position} #${result.car_ahead.driver_number} ${result.car_ahead.driver_name.split(" ").pop()?.toUpperCase()}`
                      : "CLEAR AIR"}
                  </strong>
                </span>
              </span>
              <span className="font-semibold text-[#FCD116]">
                {result?.car_ahead
                  ? `-${result.car_ahead.gap_seconds.toFixed(3)}s`
                  : "--"}
              </span>
            </div>

            <div className="flex items-center justify-between border border-white/[0.12] bg-[#0A0B0D] px-3.5 py-2.5">
              <span className="flex items-center gap-2 text-slate-400">
                <ArrowDown className="h-3.5 w-3.5 text-[#E10600]" />
                <span>
                  BEHIND:{" "}
                  <strong className="text-white">
                    {result?.car_behind
                      ? `P${result.car_behind.position} #${result.car_behind.driver_number} ${result.car_behind.driver_name.split(" ").pop()?.toUpperCase()}`
                      : "CLEAR TRACK"}
                  </strong>
                </span>
              </span>
              <span className="font-semibold text-[#E10600]">
                {result?.car_behind
                  ? `+${result.car_behind.gap_seconds.toFixed(3)}s`
                  : "--"}
              </span>
            </div>
          </div>

          {result && (
            <div className="flex items-center justify-between border-t border-white/[0.14] pt-2.5 font-mono text-[10px] tabular-nums text-slate-400">
              <span className="flex items-center gap-1">
                <Clock className="h-3 w-3 text-white" />
                ACTUAL: <strong className="text-white">{formatTotalTime(result.actual_total_time)}</strong>
              </span>
              <span className="flex items-center gap-1">
                <Gauge className="h-3 w-3 text-[#E10600]" />
                SIM: <strong className="text-[#E10600]">{formatTotalTime(result.simulated_total_time)}</strong>
              </span>
            </div>
          )}
        </section>
      </div>

      {error && (
        <div className="flex items-center gap-2.5 rounded-xl border border-rose-500/40 bg-rose-950/35 px-4 py-3 font-mono text-xs text-rose-200">
          <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Comparison Chart: Actual vs Simulated */}
      <section className="glass-panel rounded-2xl p-4 lg:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <TrendingUp className="h-4 w-4 text-[#E10600]" />
            <div>
              <h2 className="font-display text-sm font-bold italic uppercase tracking-[0.14em] text-white">
                {chartMode === "pace" ? (
                  <>
                    Actual vs Simulated <span className="text-[#E10600]">{"//"}</span> Race Pace
                  </>
                ) : (
                  <>
                    Cumulative Delta <span className="text-[#FCD116]">{"//"}</span> Sim − Actual
                  </>
                )}
              </h2>
              <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                {result
                  ? `${result.driver_name} • Pit L${result.pit_lap} onto ${result.new_compound} (+${result.selected_compound_deg_rate.toFixed(3)}s/L)`
                  : "Adjust sliders above to model a pit-stop strategy"}
              </p>
            </div>
          </div>

          <div className="inline-flex border border-white/[0.14] bg-[#0A0B0D] font-mono text-[10px]">
            <button
              type="button"
              onClick={() => setChartMode("pace")}
              className={`px-3 py-1.5 transition ${
                chartMode === "pace"
                  ? "bg-[#E10600] font-bold text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              LAP PACE
            </button>
            <button
              type="button"
              onClick={() => setChartMode("delta")}
              className={`px-3 py-1.5 transition ${
                chartMode === "delta"
                  ? "bg-[#FCD116] font-bold text-[#0A0B0D]"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              CUMULATIVE DELTA
            </button>
          </div>
        </div>

        <div className="h-[340px] w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            {chartMode === "pace" ? (
              <LineChart
                data={paceData}
                margin={{ top: 14, right: 20, left: 6, bottom: 8 }}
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
                  domain={paceDomain}
                  stroke="#64748B"
                  tick={{ fill: "#94A3B8", fontSize: 11, fontFamily: "monospace" }}
                  tickFormatter={(v: number) => `${v.toFixed(0)}s`}
                  width={52}
                />
                <Tooltip content={<SimTooltip />} />
                <Legend
                  wrapperStyle={{
                    fontFamily: "monospace",
                    fontSize: "11px",
                    paddingTop: "8px",
                  }}
                />
                <ReferenceLine
                  x={effectivePitLap}
                  stroke="#FCD116"
                  strokeDasharray="4 4"
                  strokeWidth={2}
                  label={{
                    value: `PIT L${effectivePitLap} (${compound})`,
                    position: "top",
                    fill: "#FCD116",
                    fontSize: 10,
                    fontFamily: "monospace",
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="Actual"
                  stroke={ACTUAL_COLOR}
                  strokeWidth={2.2}
                  dot={false}
                  activeDot={{ r: 5, fill: ACTUAL_COLOR, stroke: "#07090E" }}
                  connectNulls
                />
                <Line
                  type="monotone"
                  dataKey="Simulated"
                  stroke={SIMULATED_COLOR}
                  strokeWidth={2.4}
                  strokeDasharray="5 3"
                  dot={false}
                  activeDot={{ r: 5, fill: SIMULATED_COLOR, stroke: "#07090E" }}
                  connectNulls
                />
              </LineChart>
            ) : (
              <AreaChart
                data={deltaData}
                margin={{ top: 14, right: 20, left: 6, bottom: 8 }}
              >
                <defs>
                  <linearGradient id="simDeltaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#E10600" stopOpacity={0.45} />
                    <stop offset="95%" stopColor="#E10600" stopOpacity={0.04} />
                  </linearGradient>
                </defs>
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
                  tickFormatter={(v: number) => `${v > 0 ? "+" : ""}${v.toFixed(0)}s`}
                  width={56}
                />
                <ReferenceLine y={0} stroke="rgba(255,255,255,0.35)" />
                <ReferenceLine
                  x={effectivePitLap}
                  stroke="#F1F5F9"
                  strokeDasharray="4 4"
                  label={{
                    value: `PIT L${effectivePitLap}`,
                    position: "top",
                    fill: "#F1F5F9",
                    fontSize: 10,
                    fontFamily: "monospace",
                  }}
                />
                <Tooltip content={<SimTooltip isDelta />} />
                <Area
                  type="monotone"
                  dataKey="Delta"
                  name="Simulated − Actual"
                  stroke="#E10600"
                  strokeWidth={2.2}
                  fill="url(#simDeltaGrad)"
                />
              </AreaChart>
            )}
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
}
