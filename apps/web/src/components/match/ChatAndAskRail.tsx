"use client";

import { useState, type FormEvent } from "react";
import type { AskResponse, ChatMessage } from "@krikbuzz/shared";
import { api, ApiError } from "@/lib/api";
import { useAuthStore } from "@/store/useAuthStore";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";

interface ChatAndAskRailProps {
  matchId: string;
  messages: ChatMessage[];
  onLocalMessage: (msg: ChatMessage) => void;
  mode?: "both" | "chat" | "ai";
}

interface AskTurn {
  id: string;
  question: string;
  result: AskResponse;
}

const SUGGESTED_QUESTIONS = [
  "What is the current score?",
  "Who is the top scorer?",
  "What is the run rate?",
];

export function ChatAndAskRail({
  matchId,
  messages,
  onLocalMessage,
  mode = "both",
}: ChatAndAskRailProps) {
  const token = useAuthStore((s) => s.token);

  const [chatInput, setChatInput] = useState("");
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [question, setQuestion] = useState("");
  const [askLoading, setAskLoading] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [history, setHistory] = useState<AskTurn[]>([]);

  async function handleChatSubmit(event: FormEvent) {
    event.preventDefault();
    setChatError(null);

    const trimmed = chatInput.trim();
    if (!trimmed) {
      setChatError("Type a message before sending.");
      return;
    }
    if (!token) {
      setChatError("Sign in to join the live stadium chat.");
      return;
    }

    setChatSending(true);
    try {
      const saved = await api.sendChat(matchId, trimmed, token);
      onLocalMessage(saved);
      setChatInput("");
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        setChatError(`Blocked by AI moderation: ${err.message}`);
      } else if (err instanceof ApiError && err.status === 429) {
        setChatError("Rate limit reached: max 5 messages per 10 seconds.");
      } else {
        setChatError(
          err instanceof Error ? err.message : "Failed to send message."
        );
      }
    } finally {
      setChatSending(false);
    }
  }

  async function submitQuestion(text: string) {
    setAskError(null);
    const trimmed = text.trim();
    if (trimmed.length < 2) {
      setAskError("Ask a specific match question.");
      return;
    }

    setAskLoading(true);
    try {
      const response = await api.askMatch(matchId, trimmed);
      setHistory((prev) => [
        ...prev.slice(-4),
        { id: `${Date.now()}`, question: trimmed, result: response },
      ]);
      setQuestion("");
    } catch (err) {
      setAskError(
        err instanceof Error ? err.message : "Could not query AI assistant."
      );
    } finally {
      setAskLoading(false);
    }
  }

  function handleAskSubmit(event: FormEvent) {
    event.preventDefault();
    void submitQuestion(question);
  }

  return (
    <div className="space-y-5">
      {mode !== "chat" ? (
        <Card className="border-[#B7F34A]/20 bg-gradient-to-b from-[#132338] to-[#101D2D] p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-extrabold uppercase tracking-[0.14em] text-[#B7F34A]">
                Ask Krikbuzz AI
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Grounded strictly in persisted match statistics.
              </p>
            </div>
            <Badge variant="lime">AI</Badge>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {SUGGESTED_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={askLoading}
                onClick={() => void submitQuestion(q)}
                className="rounded-full border border-[#22344D] bg-[#07111F]/80 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-[#B7F34A]/50 hover:text-[#B7F34A] disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>

          {history.length > 0 ? (
            <div className="mt-3 max-h-56 space-y-2.5 overflow-y-auto pr-1">
              {history.map((turn) => (
                <div
                  key={turn.id}
                  className="space-y-1.5 rounded-xl border border-slate-400/12 bg-[#07111F]/80 p-3 text-xs"
                >
                  <p className="font-semibold text-slate-300">
                    Q: {turn.question}
                  </p>
                  <p className="leading-relaxed text-slate-100">
                    {turn.result.answer}
                  </p>
                  <p className="font-mono text-[10px] text-[#B7F34A]/80">
                    Grounded on seq #{turn.result.groundedOnSeq}
                  </p>
                </div>
              ))}
            </div>
          ) : null}

          <form onSubmit={handleAskSubmit} className="mt-3 space-y-2">
            <div className="flex gap-2">
              <Input
                aria-label="Ask Krikbuzz AI question"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask about runs, wickets, overs…"
                maxLength={400}
              />
              <Button
                type="submit"
                disabled={askLoading}
                className="shrink-0 px-3.5"
              >
                {askLoading ? "…" : "Ask"}
              </Button>
            </div>

            {askError ? (
              <p role="alert" className="text-xs text-red-400">
                {askError}
              </p>
            ) : null}
          </form>
        </Card>
      ) : null}

      {mode !== "ai" ? (
        <Card className="flex h-[420px] flex-col p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-extrabold uppercase tracking-[0.14em] text-white">
                Stadium Fan Chat
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-400">
                5 msgs / 10s limit · AI moderation active
              </p>
            </div>
            <Badge variant="neutral">Live</Badge>
          </div>

          <div
            aria-live="polite"
            className="mt-3 flex-1 space-y-2.5 overflow-y-auto rounded-xl border border-slate-400/12 bg-[#07111F]/70 p-3"
          >
            {messages.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No fan messages yet. Share your reaction respectfully!
              </p>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className="rounded-lg bg-[#101D2D]/90 px-3 py-2 text-xs leading-relaxed"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#B7F34A]">
                      {msg.displayName}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">
                      {new Date(msg.createdAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                  <p className="mt-0.5 text-slate-200">{msg.content}</p>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleChatSubmit} className="mt-3 space-y-1.5">
            <div className="flex gap-2">
              <Input
                aria-label="Fan chat message"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="React to the latest ball…"
                maxLength={500}
              />
              <Button
                type="submit"
                disabled={chatSending}
                className="shrink-0 px-3.5"
              >
                {chatSending ? "…" : "Send"}
              </Button>
            </div>
            <div className="flex items-center justify-between text-[10px] text-slate-500">
              <span>{chatError ? "" : "Keep it sporty & respectful."}</span>
              <span className="tabular-nums">{chatInput.length}/500</span>
            </div>
            {chatError ? (
              <p
                role="alert"
                className="rounded-lg border border-[#F05252]/35 bg-[#F05252]/10 px-3 py-1.5 text-xs text-red-300"
              >
                {chatError}
              </p>
            ) : null}
          </form>
        </Card>
      ) : null}
    </div>
  );
}
