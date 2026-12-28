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
          className="mt-2 font-mono text-xs font-bold uppercase tracking-wider text-[#00F0FF]"
        >
          {trimmed.replace(/^#{2,3}\s+/, "")}
        </h4>
      );
    }

    const segments = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return (
      <p key={idx} className="text-xs leading-relaxed text-slate-200">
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
                className="rounded bg-[#00F0FF]/12 px-1 py-0.5 font-mono text-[11px] tabular-nums text-[#00F0FF]"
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
    <section className="glass-panel flex h-full flex-col rounded-2xl overflow-hidden">
      <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <Terminal className="h-4 w-4 text-[#00F0FF]" />
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-[#00F0FF]">
              AI Race Engineer Tactical Comms
            </h2>
            <p className="font-mono text-[11px] text-slate-400">
              CH-01 // GROUNDED DB TOOL-CALLING
            </p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] ${
            loading
              ? "border-[#FFB800]/50 bg-[#FFB800]/15 text-[#FFB800]"
              : "border-emerald-400/35 bg-emerald-400/10 text-emerald-300"
          }`}
        >
          <Radio className={`h-3 w-3 ${loading ? "animate-pulse" : ""}`} />
          {loading ? "TX ACTIVE" : "STANDBY"}
        </span>
      </header>

      {/* Quick-fire strategy chips */}
      <div className="flex flex-wrap gap-1.5 border-b border-white/10 bg-[#0A0E17]/80 px-3 py-2.5">
        {quickChips.map((chip) => (
          <button
            key={chip.label}
            type="button"
            disabled={loading}
            onClick={() => void transmitQuery(chip.prompt)}
            className="inline-flex items-center gap-1 rounded-full border border-[#00F0FF]/30 bg-[#00F0FF]/10 px-2.5 py-1 font-mono text-[11px] text-[#00F0FF] transition hover:border-[#00F0FF] hover:bg-[#00F0FF]/20 disabled:opacity-50"
          >
            <Sparkles className="h-2.5 w-2.5 text-[#FFB800]" />
            {chip.label}
          </button>
        ))}
      </div>

      {/* Radio transcript log */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`rounded-xl border p-3 ${
              msg.role === "user"
                ? "ml-6 border-[#FFB800]/30 bg-[#FFB800]/10"
                : msg.isError
                  ? "border-rose-500/40 bg-rose-950/30"
                  : "border-white/10 bg-[#0B101B]/90"
            }`}
          >
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-wider">
              <span
                className={
                  msg.role === "user" ? "text-[#FFB800]" : "text-[#00F0FF]"
                }
              >
                {msg.role === "user" ? "PITWALL // QUERY" : "RACE ENGINEER // RX"}
              </span>

              {msg.model && (
                <span className="inline-flex items-center gap-1 text-slate-400">
                  <Cpu className="h-2.5 w-2.5" />
                  {msg.model}
                </span>
              )}
            </div>

            <div className="space-y-1">{renderFormattedText(msg.text)}</div>

            {msg.toolsUsed && msg.toolsUsed.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1 border-t border-white/[0.07] pt-2">
                {Array.from(new Set(msg.toolsUsed)).map((tool) => (
                  <span
                    key={tool}
                    className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[9px] text-slate-400"
                  >
                    fn:{tool}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}

        {loading && (
          <div className="rounded-xl border border-[#00F0FF]/30 bg-[#00F0FF]/5 p-3 font-mono text-xs text-[#00F0FF]">
            <span className="animate-pulse">
              [QUERYING MYSQL TELEMETRY &amp; COMPUTING DELTAS...]
            </span>
          </div>
        )}
      </div>

      {/* Radio input bar */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-white/10 bg-[#080B12]/95 p-3"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about pit windows, tyre deg, or undercut deltas..."
          className="flex-1 rounded-xl border border-white/15 bg-[#0D1320] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#00F0FF]/60 focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#00F0FF] px-3.5 py-2 font-mono text-xs font-bold uppercase tracking-wider text-[#07090E] transition hover:bg-[#33F3FF] disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
          TX
        </button>
      </form>
    </section>
  );
}
