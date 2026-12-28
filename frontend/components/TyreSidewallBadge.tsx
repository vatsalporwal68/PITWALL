"use client";

import { getTyreBadgeStyle } from "@/lib/formatters";

interface TyreSidewallBadgeProps {
  compound: string;
  age?: number | null;
  size?: "sm" | "md" | "lg";
}

export function TyreSidewallBadge({
  compound,
  age,
  size = "sm",
}: TyreSidewallBadgeProps) {
  const style = getTyreBadgeStyle(compound);
  const dim = size === "lg" ? 40 : size === "md" ? 32 : 24;
  const strokeWidth = size === "lg" ? 4.5 : size === "md" ? 3.8 : 3;
  const r = (dim - strokeWidth) / 2 - 1;
  const c = dim / 2;
  const circumference = 2 * Math.PI * r;
  // Two crisp Pirelli-style sidewall arcs (120 deg each) with clean gaps
  const arcLen = circumference * 0.34;
  const gapLen = circumference * 0.16;

  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className="relative inline-flex shrink-0 items-center justify-center rounded-full bg-[#0A0B0D]"
        style={{ width: dim, height: dim }}
        title={`${style.label} compound`}
      >
        <svg
          width={dim}
          height={dim}
          viewBox={`0 0 ${dim} ${dim}`}
          className="absolute inset-0 -rotate-90"
        >
          {/* Rubber sidewall base ring */}
          <circle
            cx={c}
            cy={c}
            r={r}
            fill="none"
            stroke="rgba(255,255,255,0.14)"
            strokeWidth={strokeWidth}
          />
          {/* Pirelli painted sidewall arcs */}
          <circle
            cx={c}
            cy={c}
            r={r}
            fill="none"
            stroke={style.hex}
            strokeWidth={strokeWidth}
            strokeDasharray={`${arcLen} ${gapLen}`}
            strokeLinecap="butt"
          />
        </svg>
        <span
          className={`font-display relative z-10 font-extrabold italic leading-none ${
            size === "lg"
              ? "text-sm"
              : size === "md"
                ? "text-xs"
                : "text-[10px]"
          }`}
          style={{ color: style.hex }}
        >
          {style.code}
        </span>
      </span>

      {age !== undefined && age !== null && (
        <span className="font-mono text-[11px] font-semibold tabular-nums text-[#F1F5F9]">
          {age}
          <span className="text-[9px] text-slate-400">L</span>
        </span>
      )}
    </span>
  );
}
