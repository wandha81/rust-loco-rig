"use client";

import { Square, Volume2 } from "lucide-react";
import type { SpokenReply } from "./speech-text";
import type { VoiceChat } from "./use-voice-chat";

/** Reads one reply aloud, or stops it. Not rendered where the browser cannot speak. */
export function ListenButton({ reply, voice }: { reply: SpokenReply; voice: VoiceChat }) {
  if (!voice.canRead) return null;
  const reading = voice.speakingId === reply.id;
  const Icon = reading ? Square : Volume2;
  return (
    <button
      type="button"
      onClick={() => voice.toggleRead(reply)}
      aria-label={reading ? "Stop reading this reply aloud" : "Listen to this reply"}
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${reading ? "bg-mint-100 text-mint-800" : "text-ink-3 hover:bg-paper hover:text-ink"}`}
    >
      <Icon size={12} aria-hidden="true" /> {reading ? "Stop" : "Listen"}
    </button>
  );
}
