export function formatLapTime(seconds: number | null): string {
  if (seconds === null || Number.isNaN(seconds)) {
    return "--:--.---";
  }
  const mins = Math.floor(seconds / 60);
  const rem = seconds - mins * 60;
  const secStr = rem.toFixed(3).padStart(6, "0");
  return mins > 0 ? `${mins}:${secStr}` : `${secStr}s`;
}

export function getTeamAccent(team: string): string {
  const t = team.toLowerCase();
  if (t.includes("red bull")) return "#3671C6";
  if (t.includes("ferrari")) return "#E8002D";
  if (t.includes("mercedes")) return "#00D2BE";
  if (t.includes("mclaren")) return "#FF8000";
  if (t.includes("aston")) return "#229971";
  if (t.includes("rb")) return "#6692FF";
  if (t.includes("haas")) return "#B6BABD";
  if (t.includes("williams")) return "#64C4FF";
  if (t.includes("alpine")) return "#FF87BC";
  if (t.includes("sauber") || t.includes("kick")) return "#52E252";
  return "#00F0FF";
}

export function getTyreBadgeStyle(compound: string): {
  code: string;
  label: string;
  ring: string;
  text: string;
  bg: string;
} {
  const c = compound.toLowerCase();
  if (c === "soft") {
    return {
      code: "S",
      label: "SOFT",
      ring: "border-[#FF3B5C]/70 shadow-[0_0_10px_rgba(255,59,92,0.35)]",
      text: "text-[#FF3B5C]",
      bg: "bg-[#FF3B5C]/15",
    };
  }
  if (c === "medium") {
    return {
      code: "M",
      label: "MED",
      ring: "border-[#FFB800]/75 shadow-[0_0_10px_rgba(255,184,0,0.35)]",
      text: "text-[#FFB800]",
      bg: "bg-[#FFB800]/15",
    };
  }
  if (c === "hard") {
    return {
      code: "H",
      label: "HARD",
      ring: "border-[#E2E8F0]/70 shadow-[0_0_10px_rgba(226,232,240,0.22)]",
      text: "text-[#F1F5F9]",
      bg: "bg-white/10",
    };
  }
  if (c === "intermediate") {
    return {
      code: "I",
      label: "INT",
      ring: "border-[#22C55E]/70",
      text: "text-[#22C55E]",
      bg: "bg-[#22C55E]/15",
    };
  }
  if (c === "wet") {
    return {
      code: "W",
      label: "WET",
      ring: "border-[#38BDF8]/70",
      text: "text-[#38BDF8]",
      bg: "bg-[#38BDF8]/15",
    };
  }
  return {
    code: "?",
    label: compound.toUpperCase().slice(0, 4) || "UNK",
    ring: "border-white/25",
    text: "text-slate-300",
    bg: "bg-white/5",
  };
}
