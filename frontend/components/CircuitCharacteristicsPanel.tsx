"use client";

interface CircuitCharacteristicsPanelProps {
  circuitName: string;
  laps: number | null;
}

interface RatingMetric {
  label: string;
  value: number; // 1 to 5
}

const BAHRAIN_RATINGS: RatingMetric[] = [
  { label: "TRACTION", value: 4 },
  { label: "BRAKING", value: 4 },
  { label: "LATERAL", value: 3 },
  { label: "TYRE STRESS", value: 3 },
  { label: "TRACK EVOLUTION", value: 4 },
  { label: "ASPHALT GRIP", value: 3 },
  { label: "ASPHALT ABRASION", value: 5 },
  { label: "DOWNFORCE", value: 3 },
];

const DEFAULT_RATINGS: RatingMetric[] = [
  { label: "TRACTION", value: 3 },
  { label: "BRAKING", value: 3 },
  { label: "LATERAL", value: 4 },
  { label: "TYRE STRESS", value: 3 },
  { label: "TRACK EVOLUTION", value: 3 },
  { label: "ASPHALT GRIP", value: 3 },
  { label: "ASPHALT ABRASION", value: 3 },
  { label: "DOWNFORCE", value: 3 },
];

export function CircuitCharacteristicsPanel({
  circuitName,
  laps,
}: CircuitCharacteristicsPanelProps) {
  const isBahrain = circuitName.toLowerCase().includes("bahrain");
  const ratings = isBahrain ? BAHRAIN_RATINGS : DEFAULT_RATINGS;
  const lapCount = laps ?? (isBahrain ? 57 : 52);
  const circuitLen = isBahrain ? "5.412 KM" : "5.300 KM";
  const raceDist = isBahrain
    ? `${(5.412 * lapCount).toFixed(3)} KM`
    : `${(5.3 * lapCount).toFixed(1)} KM`;
  const lapRecord = isBahrain ? "1:31.447" : "--:--.---";
  const lapRecordHolder = isBahrain ? "P. DE LA ROSA (2005)" : "SESSION BEST";

  return (
    <section className="glass-panel flex flex-col gap-3 px-4 py-3 lg:px-5">
      {/* Top Row: Title + Stat Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.14] pb-2.5">
        <div className="flex items-center gap-2.5">
          <span className="inline-block h-4 w-1 bg-[#E10600]" />
          <h2 className="font-display text-sm font-bold italic uppercase tracking-[0.14em] text-white">
            Circuit Characteristics <span className="text-[#E10600]">{"//"}</span>{" "}
            <span className="text-slate-400">Pirelli Index</span>
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 font-mono text-[11px] tabular-nums">
          <div className="flex items-baseline gap-1.5">
            <span className="text-[9px] uppercase tracking-widest text-slate-400">
              Race Distance
            </span>
            <span className="font-bold text-white">{raceDist}</span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-[9px] uppercase tracking-widest text-slate-400">
              Laps
            </span>
            <span className="font-bold text-white">{lapCount}</span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-[9px] uppercase tracking-widest text-slate-400">
              Circuit Length
            </span>
            <span className="font-bold text-white">{circuitLen}</span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-[9px] uppercase tracking-widest text-slate-400">
              Lap Record
            </span>
            <span className="font-bold text-[#FCD116]">{lapRecord}</span>
            <span className="hidden text-[9px] text-slate-500 xl:inline">
              {lapRecordHolder}
            </span>
          </div>
        </div>
      </div>

      {/* 8 Pirelli 1-5 Horizontal Bar Meters */}
      <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4 xl:grid-cols-8">
        {ratings.map((metric) => (
          <div key={metric.label} className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-1">
              <span className="truncate font-mono text-[9px] font-semibold uppercase tracking-wider text-slate-300">
                {metric.label}
              </span>
              <span className="font-mono text-[10px] font-bold tabular-nums text-white">
                {metric.value}
                <span className="text-slate-500">/5</span>
              </span>
            </div>

            {/* 5-segment notched bar */}
            <div className="grid h-2 grid-cols-5 gap-[2px]">
              {[1, 2, 3, 4, 5].map((notch) => (
                <div
                  key={notch}
                  className={
                    notch <= metric.value
                      ? "bg-[#E10600]"
                      : "bg-white/[0.12]"
                  }
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
