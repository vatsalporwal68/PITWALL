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
  if (t.includes("ferrari")) return "#E10600";
  if (t.includes("mercedes")) return "#00D2BE";
  if (t.includes("mclaren")) return "#FF8000";
  if (t.includes("aston")) return "#229971";
  if (t.includes("rb")) return "#6692FF";
  if (t.includes("haas")) return "#B6BABD";
  if (t.includes("williams")) return "#64C4FF";
  if (t.includes("alpine")) return "#FF87BC";
  if (t.includes("sauber") || t.includes("kick")) return "#52E252";
  return "#F1F5F9";
}

export function getTyreBadgeStyle(compound: string): {
  code: string;
  label: string;
  hex: string;
  ring: string;
  text: string;
  bg: string;
} {
  const c = compound.toLowerCase();
  if (c === "soft") {
    return {
      code: "S",
      label: "SOFT",
      hex: "#E10600",
      ring: "border-[#E10600]",
      text: "text-[#E10600]",
      bg: "bg-[#E10600]/12",
    };
  }
  if (c === "medium") {
    return {
      code: "M",
      label: "MED",
      hex: "#FCD116",
      ring: "border-[#FCD116]",
      text: "text-[#FCD116]",
      bg: "bg-[#FCD116]/12",
    };
  }
  if (c === "hard") {
    return {
      code: "H",
      label: "HARD",
      hex: "#F1F5F9",
      ring: "border-[#F1F5F9]",
      text: "text-[#F1F5F9]",
      bg: "bg-[#F1F5F9]/12",
    };
  }
  if (c === "intermediate") {
    return {
      code: "I",
      label: "INT",
      hex: "#00D2BE",
      ring: "border-[#00D2BE]",
      text: "text-[#00D2BE]",
      bg: "bg-[#00D2BE]/12",
    };
  }
  if (c === "wet") {
    return {
      code: "W",
      label: "WET",
      hex: "#38BDF8",
      ring: "border-[#38BDF8]",
      text: "text-[#38BDF8]",
      bg: "bg-[#38BDF8]/12",
    };
  }
  return {
    code: "?",
    label: compound.toUpperCase().slice(0, 4) || "UNK",
    hex: "#94A3B8",
    ring: "border-white/30",
    text: "text-slate-300",
    bg: "bg-white/5",
  };
}
