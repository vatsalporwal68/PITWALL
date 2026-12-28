"use client";

import { FormEvent, useState } from "react";
import { Cpu, Radio, Send, Sparkles, Terminal } from "lucide-react";
import type { AiStrategyResponse, TelemetryEntry } from "@/types/telemetry";

interface AiCommsPanelProps {
  apiBaseUrl: string;
  raceId: number | null;
  raceName: string;
  selectedEntry: TelemetryEntry | null;
}

interface CommsMessage {
  id: string;
  role: "user" | "engineer";
  text: string;
  model?: string;
  toolsUsed?: string[];
  isError?: boolean;
}

function renderFormattedText(text: string) {
  return text.split("\n").map((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) {
      return <div key={idx} className="h-2" />;
    }

    if (trimmed.startsWith("### ") || trimmed.startsWith("## ")) {
      return (
        <h4
          key={idx}
          className="font-display mt-2 text-sm font-bold italic uppercase tracking-wider text-white"
        >
          {trimmed.replace(/^#{2,3}\s+/, "")}
        </h4>
      );
    }

    const segments = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return (
      <p key={idx} className="font-mono text-[11px] leading-relaxed text-slate-300">
        {segments.map((part, pIdx) => {
          if (part.startsWith("**") && part.endsWith("**")) {
            return (
              <strong key={pIdx} className="font-semibold text-white">
                {part.slice(2, -2)}
              </strong>
            );
          }
          if (part.startsWith("`") && part.endsWith("`")) {
            return (
              <code
                key={pIdx}
                className="bg-white/[0.08] px-1 py-0.5 font-mono text-[10px] tabular-nums text-[#FCD116]"
              >
                {part.slice(1, -1)}
              </code>
            );
          }
          return <span key={pIdx}>{part}</span>;
        })}
      </p>
    );
  });
}

export function AiCommsPanel({
  apiBaseUrl,
  raceId,
  raceName,
  selectedEntry,
}: AiCommsPanelProps) {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<CommsMessage[]>([
    {
      id: "init",
      role: "engineer",
      text: `Pitwall Race Engineer online for **${raceName || "active session"}**. Every response is grounded strictly in SQLAlchemy race telemetry. Select a tactical chip or transmit a custom strategy query.`,
      model: "gemini-engineer",
      toolsUsed: ["ready"],
    },
  ]);

  const quickChips = [
    {
      label: "Analyze Tyre Cliff",
      prompt:
        "Analyze tyre degradation across stints in the 2024 Bahrain Grand Prix and identify where drivers hit the tyre cliff.",
    },
    {
      label: "Undercut Window",
      prompt:
        "Compare Carlos Sainz and Charles Leclerc between laps 10 and 20 in the 2024 Bahrain Grand Prix: pit windows, tyre degradation, and undercut/overcut deltas.",
    },
    {
      label: "Sector 2 Pace Delta",
      prompt:
        "Compare Sector 1, Sector 2, and Sector 3 pace deltas between Max Verstappen and Sergio Perez in the 2024 Bahrain Grand Prix.",
    },
    ...(selectedEntry
      ? [
          {
            label: `Focus: ${selectedEntry.driver_name.split(" ").pop()}`,
            prompt: `Give a full race engineer stint and tyre degradation breakdown for ${selectedEntry.driver_name} in ${raceName || "the 2024 Bahrain Grand Prix"}, including pit windows.`,
          },
        ]
      : []),
  ];

  async function transmitQuery(promptText: string) {
    const trimmed = promptText.trim();
    if (!trimmed || loading) return;

    const userMsg: CommsMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setQuestion("");
    setLoading(true);

    try {
      const res = await fetch(`${apiBaseUrl}/ai/strategy-query`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: trimmed,
          race_id: raceId,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || `HTTP ${res.status}`);
      }

      const payload = data as AiStrategyResponse;
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "engineer",
          text: payload.answer,
          model: payload.model,
          toolsUsed: payload.tools_used,
        },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to reach AI Engineer";
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "engineer",
          text: `Telemetry link error: ${msg}`,
          isError: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void transmitQuery(question);
  }

  return (
    <section className="glass-panel flex h-full flex-col overflow-hidden">
      <header className="flex items-center justify-between border-b border-white/[0.14] px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <Terminal className="h-3.5 w-3.5 text-[#E10600]" />
          <div>
            <h2 className="font-display text-sm font-bold italic uppercase tracking-[0.14em] text-white">
              Race Engineer <span className="text-[#E10600]">{"//"}</span> Comms
            </h2>
            <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
              CH-01 • Grounded DB Tool-Calling
            </p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 border px-2 py-1 font-mono text-[9px] font-semibold uppercase tracking-widest ${
            loading
              ? "border-[#FCD116]/60 bg-[#FCD116]/12 text-[#FCD116]"
              : "border-[#00D2BE]/50 bg-[#00D2BE]/10 text-[#00D2BE]"
          }`}
        >
          <Radio className={`h-3 w-3 ${loading ? "animate-pulse" : ""}`} />
          {loading ? "TX ACTIVE" : "STANDBY"}
        </span>
      </header>

      {/* Quick-fire strategy chips */}
      <div className="flex flex-wrap gap-1.5 border-b border-white/[0.14] bg-[#0A0B0D] px-3 py-2">
        {quickChips.map((chip) => (
          <button
            key={chip.label}
            type="button"
            disabled={loading}
            onClick={() => void transmitQuery(chip.prompt)}
            className="inline-flex items-center gap-1 border border-white/[0.16] bg-[#111316] px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-slate-200 transition hover:border-[#E10600] hover:text-white disabled:opacity-50"
          >
            <Sparkles className="h-2.5 w-2.5 text-[#E10600]" />
            {chip.label}
          </button>
        ))}
      </div>

      {/* Radio transcript log */}
      <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`border p-3 ${
              msg.role === "user"
                ? "ml-6 border-white/[0.14] border-r-2 border-r-[#FCD116] bg-[#0A0B0D]"
                : msg.isError
                  ? "border-[#E10600]/60 bg-[#E10600]/10"
                  : "border-white/[0.12] border-l-2 border-l-[#E10600] bg-[#0A0B0D]"
            }`}
          >
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[9px] uppercase tracking-widest">
              <span
                className={
                  msg.role === "user" ? "text-[#FCD116]" : "text-[#E10600]"
                }
              >
                {msg.role === "user" ? "PITWALL // QUERY" : "RACE ENGINEER // RX"}
              </span>

              {msg.model && (
                <span className="inline-flex items-center gap-1 text-slate-500">
                  <Cpu className="h-2.5 w-2.5" />
                  {msg.model}
                </span>
              )}
            </div>

            <div className="space-y-1">{renderFormattedText(msg.text)}</div>

            {msg.toolsUsed && msg.toolsUsed.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1 border-t border-white/[0.08] pt-2">
                {Array.from(new Set(msg.toolsUsed)).map((tool) => (
                  <span
                    key={tool}
                    className="border border-white/[0.1] bg-[#111316] px-1.5 py-0.5 font-mono text-[9px] text-slate-400"
                  >
                    fn:{tool}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}

        {loading && (
          <div className="border border-[#FCD116]/40 bg-[#FCD116]/5 p-3 font-mono text-[10px] uppercase tracking-widest text-[#FCD116]">
            <span className="animate-pulse">
              [QUERYING MYSQL TELEMETRY &amp; COMPUTING DELTAS...]
            </span>
          </div>
        )}
      </div>

      {/* Radio input bar */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-white/[0.14] bg-[#0A0B0D] p-2.5"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about pit windows, tyre deg, or undercut deltas..."
          className="flex-1 border border-white/[0.16] bg-[#111316] px-3 py-2 font-mono text-[11px] text-[#F1F5F9] placeholder:text-slate-500 focus:border-[#E10600] focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="inline-flex items-center gap-1.5 bg-[#E10600] px-3.5 py-2 font-display text-xs font-bold italic uppercase tracking-widest text-white transition hover:bg-[#ff1e19] disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
          TX
        </button>
      </form>
    </section>
  );
}
