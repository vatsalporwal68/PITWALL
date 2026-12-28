"use client";

import { Activity, Timer } from "lucide-react";
import { TyreSidewallBadge } from "@/components/TyreSidewallBadge";
import { formatLapTime, getTeamAccent } from "@/lib/formatters";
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
    <section className="glass-panel flex h-full flex-col overflow-hidden">
      <header className="flex items-center justify-between border-b border-white/[0.14] px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          {isLive ? (
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#00D2BE] opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#00D2BE]" />
            </span>
          ) : (
            <span className="inline-block h-4 w-1 bg-[#E10600]" />
          )}
          <div>
            <h2 className="font-display text-sm font-bold italic uppercase tracking-[0.14em] text-white">
              Timing Tower <span className="text-[#E10600]">{"//"}</span> Classification
            </h2>
            <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
              {liveLap !== null
                ? `Lap ${liveLap}${totalLaps ? ` / ${totalLaps}` : ""} • Live Gaps & Tyre Age`
                : "Pirelli Compound Rings, Stint Age & Pace"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 border border-white/[0.14] bg-[#0A0B0D] px-2.5 py-1 font-mono text-[10px] tabular-nums text-[#F1F5F9]">
          <Activity className="h-3 w-3 text-[#E10600]" />
          <span>{entries.length} CARS</span>
        </div>
      </header>

      <div className="grid grid-cols-[40px_1fr_70px_78px_72px] items-center gap-2 border-b border-white/[0.14] bg-[#0A0B0D] px-3 py-2 font-mono text-[9px] font-semibold uppercase tracking-widest text-slate-400">
        <span>POS</span>
        <span>DRIVER / TEAM</span>
        <span className="text-center">TYRE</span>
        <span className="text-right">BEST</span>
        <span className="text-right">{isLive ? "GAP" : "LAST"}</span>
      </div>

      <div className="flex-1 divide-y divide-white/[0.08] overflow-y-auto">
        {loading ? (
          <div className="flex h-64 items-center justify-center font-mono text-xs uppercase tracking-widest text-slate-400">
            Syncing Telemetry Stream...
          </div>
        ) : entries.length === 0 ? (
          <div className="flex h-64 items-center justify-center px-4 text-center font-mono text-xs text-slate-400">
            No telemetry rows recorded for this race.
          </div>
        ) : (
          entries.map((entry, idx) => {
            const pos = entry.finishing_position ?? idx + 1;
            const isSelected = entry.race_entry_id === selectedEntryId;
            const isSessionFastest =
              fastestBestLap !== null && entry.best_lap_time === fastestBestLap;
            const teamColor = getTeamAccent(entry.team);

            return (
              <button
                key={entry.race_entry_id}
                type="button"
                onClick={() => onSelectEntry(entry)}
                className={`relative grid w-full grid-cols-[40px_1fr_70px_78px_72px] items-center gap-2 px-3 py-2 text-left transition-colors ${
                  isSelected
                    ? "bg-[#E10600]/[0.12]"
                    : "hover:bg-white/[0.04]"
                }`}
              >
                {isSelected && (
                  <span className="absolute bottom-0 left-0 top-0 w-[3px] bg-[#E10600]" />
                )}

                <div className="font-mono tabular-nums">
                  <span
                    className={`font-display text-sm font-extrabold italic ${
                      pos === 1
                        ? "text-[#E10600]"
                        : pos <= 3
                          ? "text-[#FCD116]"
                          : "text-slate-300"
                    }`}
                  >
                    P{String(pos).padStart(2, "0")}
                  </span>
                </div>

                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-6 w-[3px] shrink-0"
                    style={{ backgroundColor: teamColor }}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] tabular-nums text-slate-500">
                        {String(entry.driver_number).padStart(2, "0")}
                      </span>
                      <span className="truncate font-mono text-[11px] font-semibold text-[#F1F5F9]">
                        {entry.driver_name}
                      </span>
                    </div>
                    <div className="truncate font-mono text-[9px] uppercase tracking-wider text-slate-500">
                      {entry.team}
                    </div>
                  </div>
                </div>

                <div className="flex justify-center">
                  <TyreSidewallBadge
                    compound={entry.current_compound}
                    age={entry.stint_age}
                    size="sm"
                  />
                </div>

                <div
                  className={`text-right font-mono text-[11px] tabular-nums ${
                    isSessionFastest
                      ? "font-bold text-[#FCD116]"
                      : "text-[#F1F5F9]"
                  }`}
                >
                  {formatLapTime(entry.best_lap_time)}
                </div>

                <div className="text-right font-mono text-[10px] tabular-nums text-slate-400">
                  {isLive && entry.gap_to_leader !== undefined
                    ? formatGap(entry.gap_to_leader, pos)
                    : formatLapTime(entry.last_lap_time)}
                </div>
              </button>
            );
          })
        )}
      </div>

      <footer className="flex items-center justify-between border-t border-white/[0.14] bg-[#0A0B0D] px-4 py-2 font-mono text-[9px] uppercase tracking-widest text-slate-400">
        <span className="flex items-center gap-1.5">
          <Timer className="h-3 w-3 text-[#FCD116]" />
          <span className="text-[#FCD116]">YELLOW</span> = FASTEST LAP
        </span>
        <span>CLICK ROW TO LOCK CAR</span>
      </footer>
    </section>
  );
}
