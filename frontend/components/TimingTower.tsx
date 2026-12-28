"use client";

import { Activity, Disc, Timer } from "lucide-react";
import {
  formatLapTime,
  getTeamAccent,
  getTyreBadgeStyle,
} from "@/lib/formatters";
import type { TelemetryEntry } from "@/types/telemetry";

interface TimingTowerProps {
  entries: TelemetryEntry[];
  selectedEntryId: number | null;
  onSelectEntry: (entry: TelemetryEntry) => void;
  loading: boolean;
  isLive?: boolean;
  liveLap?: number | null;
  totalLaps?: number | null;
}

function formatGap(gap: number | null | undefined, pos: number): string {
  if (pos === 1) return "LEADER";
  if (gap === null || gap === undefined || Number.isNaN(gap)) return "--";
  return `+${gap.toFixed(3)}s`;
}

export function TimingTower({
  entries,
  selectedEntryId,
  onSelectEntry,
  loading,
  isLive = false,
  liveLap = null,
  totalLaps = null,
}: TimingTowerProps) {
  const fastestBestLap = entries.reduce<number | null>((min, entry) => {
    if (entry.best_lap_time === null) return min;
    return min === null ? entry.best_lap_time : Math.min(min, entry.best_lap_time);
  }, null);

  return (
    <section className="glass-panel flex h-full flex-col rounded-2xl overflow-hidden">
      <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-2.5">
          {isLive ? (
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_10px_#34D399]" />
            </span>
          ) : (
            <span className="flex h-2 w-2 rounded-full bg-[#00F0FF] shadow-[0_0_8px_#00F0FF]" />
          )}
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-[#00F0FF]">
              Live Telemetry Timing Tower
            </h2>
            <p className="text-[11px] text-slate-400">
              {liveLap !== null
                ? `Streaming Lap ${liveLap}${totalLaps ? ` / ${totalLaps}` : ""} • Intervals & tyre age`
                : "Classification, tyre compounds, stint age & pace"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 rounded-full border border-[#00F0FF]/25 bg-[#00F0FF]/10 px-2.5 py-1 font-mono text-[11px] tabular-nums text-[#00F0FF]">
          <Activity className="h-3 w-3" />
          <span>{entries.length} CARS</span>
        </div>
      </header>

      <div className="grid grid-cols-[44px_1fr_56px_52px_80px_76px] items-center gap-2 border-b border-white/10 bg-[#0A0E17]/90 px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-slate-400">
        <span>POS</span>
        <span>DRIVER / TEAM</span>
        <span className="text-center">TYRE</span>
        <span className="text-right">AGE</span>
        <span className="text-right">BEST</span>
        <span className="text-right">{isLive ? "GAP" : "LAST"}</span>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
        {loading ? (
          <div className="flex h-64 items-center justify-center font-mono text-xs text-slate-400">
            SYNCING TELEMETRY STREAM...
          </div>
        ) : entries.length === 0 ? (
          <div className="flex h-64 items-center justify-center px-4 text-center font-mono text-xs text-slate-400">
            No telemetry rows recorded for this race. Select the ingested 2024 Bahrain Grand Prix.
          </div>
        ) : (
          entries.map((entry, idx) => {
            const pos = entry.finishing_position ?? idx + 1;
            const isSelected = entry.race_entry_id === selectedEntryId;
            const isSessionFastest =
              fastestBestLap !== null && entry.best_lap_time === fastestBestLap;
            const teamColor = getTeamAccent(entry.team);
            const tyre = getTyreBadgeStyle(entry.current_compound);

            return (
              <button
                key={entry.race_entry_id}
                type="button"
                onClick={() => onSelectEntry(entry)}
                className={`grid w-full grid-cols-[44px_1fr_56px_52px_80px_76px] items-center gap-2 px-3 py-2.5 text-left transition-colors ${
                  isSelected
                    ? "bg-[#00F0FF]/12 ring-1 ring-inset ring-[#00F0FF]/45"
                    : "hover:bg-white/[0.04]"
                }`}
              >
                <div className="flex items-center gap-1.5 font-mono tabular-nums">
                  <span
                    className={`w-6 text-xs font-bold ${
                      pos === 1
                        ? "text-[#00F0FF]"
                        : pos <= 3
                          ? "text-[#FFB800]"
                          : "text-slate-300"
                    }`}
                  >
                    P{String(pos).padStart(2, "0")}
                  </span>
                </div>

                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-6 w-1 shrink-0 rounded-full"
                    style={{ backgroundColor: teamColor }}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[11px] tabular-nums text-slate-400">
                        #{entry.driver_number}
                      </span>
                      <span className="truncate text-xs font-semibold text-slate-100">
                        {entry.driver_name}
                      </span>
                    </div>
                    <div className="truncate text-[10px] text-slate-400">
                      {entry.team}
                    </div>
                  </div>
                </div>

                <div className="flex justify-center">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider ${tyre.ring} ${tyre.bg} ${tyre.text}`}
                  >
                    <Disc className="h-2.5 w-2.5" />
                    {tyre.code}
                  </span>
                </div>

                <div className="text-right font-mono text-[11px] tabular-nums text-[#FFB800]">
                  {entry.stint_age}L
                </div>

                <div
                  className={`text-right font-mono text-[11px] tabular-nums ${
                    isSessionFastest
                      ? "font-semibold text-[#00F0FF]"
                      : "text-slate-200"
                  }`}
                >
                  {formatLapTime(entry.best_lap_time)}
                </div>

                <div className="text-right font-mono text-[11px] tabular-nums text-slate-400">
                  {isLive && entry.gap_to_leader !== undefined
                    ? formatGap(entry.gap_to_leader, pos)
                    : formatLapTime(entry.last_lap_time)}
                </div>
              </button>
            );
          })
        )}
      </div>

      <footer className="flex items-center justify-between border-t border-white/10 bg-[#080B12]/90 px-4 py-2 font-mono text-[10px] text-slate-400">
        <span className="flex items-center gap-1.5">
          <Timer className="h-3 w-3 text-[#00F0FF]" />
          <span className="text-[#00F0FF]">CYAN</span> = SESSION BEST LAP
        </span>
        <span>CLICK ROW TO FOCUS CAR</span>
      </footer>
    </section>
  );
}
