"use client";

import { useState, type FormEvent } from "react";
import type { AskResponse, ChatMessage } from "@krikbuzz/shared";
import { api, ApiError } from "@/lib/api";
import { useAuthStore } from "@/store/useAuthStore";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";

interface ChatAndAskRailProps {
  matchId: string;
  messages: ChatMessage[];
  onLocalMessage: (msg: ChatMessage) => void;
}

export function ChatAndAskRail({
  matchId,
  messages,
  onLocalMessage,
}: ChatAndAskRailProps) {
  const token = useAuthStore((s) => s.token);

  const [chatInput, setChatInput] = useState("");
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [question, setQuestion] = useState("");
  const [askLoading, setAskLoading] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [askResult, setAskResult] = useState<AskResponse | null>(null);

  async function handleChatSubmit(event: FormEvent) {
    event.preventDefault();
    setChatError(null);

    const trimmed = chatInput.trim();
    if (!trimmed) {
      setChatError("Enter a message first.");
      return;
    }
    if (!token) {
      setChatError("Sign in to participate in fan chat.");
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
        setChatError("Rate limit reached: 5 messages per 10 seconds.");
      } else {
        setChatError(err instanceof Error ? err.message : "Failed to send message.");
      }
    } finally {
      setChatSending(false);
    }
  }

  async function handleAskSubmit(event: FormEvent) {
    event.preventDefault();
    setAskError(null);

    const trimmed = question.trim();
    if (trimmed.length < 2) {
      setAskError("Ask a specific match question (e.g., Who is the top scorer?).");
      return;
    }

    setAskLoading(true);
    try {
      const response = await api.askMatch(matchId, trimmed);
      setAskResult(response);
    } catch (err) {
      setAskError(err instanceof Error ? err.message : "Could not query assistant.");
    } finally {
      setAskLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card className="p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
            Ask Krikbuzz AI
          </h2>
          <span className="text-[10px] text-slate-500">Grounded</span>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          Answers strictly from persisted match facts — never invents stats.
        </p>

        <form onSubmit={handleAskSubmit} className="mt-3 space-y-2">
          <div className="flex gap-2">
            <Input
              aria-label="Ask Krikbuzz AI question"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Who is the top scorer?"
              maxLength={400}
            />
            <Button type="submit" disabled={askLoading} className="shrink-0 px-3">
              {askLoading ? "…" : "Ask"}
            </Button>
          </div>

          {askError ? (
            <p role="alert" className="text-xs text-rose-400">
              {askError}
            </p>
          ) : null}

          {askResult ? (
            <div className="mt-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs text-slate-200">
              <p>{askResult.answer}</p>
              <p className="mt-2 font-mono text-[10px] text-slate-500">
                Grounded on seq #{askResult.groundedOnSeq}
              </p>
            </div>
          ) : null}
        </form>
      </Card>

      <Card className="flex h-[420px] flex-col p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            Live Fan Chat
          </h2>
          <span className="text-[10px] text-slate-500">5/10s · AI Mod</span>
        </div>

        <div
          aria-live="polite"
          className="mt-3 flex-1 space-y-2 overflow-y-auto rounded-lg border border-slate-800/80 bg-slate-950/60 p-3"
        >
          {messages.length === 0 ? (
            <p className="text-xs text-slate-500">
              No messages yet. Cheer your team respectfully!
            </p>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className="text-xs leading-relaxed text-slate-200">
                <span className="font-semibold text-emerald-400">
                  {msg.displayName}:
                </span>{" "}
                <span>{msg.content}</span>
              </div>
            ))
          )}
        </div>

        <form onSubmit={handleChatSubmit} className="mt-3 space-y-2">
          <div className="flex gap-2">
            <Input
              aria-label="Fan chat message"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="React to the latest ball…"
              maxLength={500}
            />
            <Button type="submit" disabled={chatSending} className="shrink-0 px-3">
              {chatSending ? "…" : "Send"}
            </Button>
          </div>
          {chatError ? (
            <p role="alert" className="text-xs text-rose-400">
              {chatError}
            </p>
          ) : null}
        </form>
      </Card>
    </div>
  );
}
