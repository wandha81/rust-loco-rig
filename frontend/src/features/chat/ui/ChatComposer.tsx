"use client";

import { Check, Languages, Mic, Send, SlidersHorizontal, Square } from "lucide-react";
import { useState, type RefObject } from "react";
import { MAX_MESSAGE_CHARS, joinTranscript, resolveSttLang, type VoicePhase, type VoicePrefs } from "./voice";
import type { VoiceChat } from "./use-voice-chat";

const MIC_LABEL: Record<VoicePhase, string> = {
  idle: "Start voice input",
  listening: "Stop voice input",
  confirming: "Cancel voice confirm",
  speaking: "Stop reading aloud",
};
const ALERT = "mb-2 rounded-lg bg-clay-100 px-3 py-2 text-[13px] font-medium text-clay-800";

/** The message box of every chat panel: typing, speaking, and the check before a spoken message goes out. */
export function ChatComposer({
  id,
  label,
  placeholder,
  draft,
  setDraft,
  voice,
  pending,
  disabled = false,
  settingsOpen = false,
  inputRef,
}: {
  id: string;
  label: string;
  placeholder: string;
  draft: string;
  setDraft: (text: string) => void;
  voice: VoiceChat;
  /** A reply is on its way: typing goes on, but nothing can be sent or dictated. */
  pending: boolean;
  disabled?: boolean;
  /** Whether the voice settings start open; for panels with room to spare. */
  settingsOpen?: boolean;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
}) {
  const [showSettings, setShowSettings] = useState(settingsOpen);
  const listening = voice.phase === "listening";
  const message = voice.heard ? joinTranscript(draft, voice.heard) : draft;
  const tooLong = message.trim().length > MAX_MESSAGE_CHARS;
  const micLabel = voice.canListen === false ? "Voice input needs Chrome or Edge" : MIC_LABEL[voice.phase];

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        voice.submit();
      }}
    >
      {voice.notice && <p className="mb-2 rounded-lg bg-sun-100 px-3 py-2 text-[13px] font-medium text-sun-800">{voice.notice}</p>}
      {voice.error && <p role="alert" className={ALERT}>{voice.error}</p>}
      {tooLong && (
        <p role="alert" className={ALERT}>
          Keep it under {MAX_MESSAGE_CHARS.toLocaleString()} characters (voice transcript included).
        </p>
      )}
      {voice.phase === "confirming" && <ConfirmSend voice={voice} />}

      {voice.canListen === false && (
        <p className="mb-2 text-[11px] leading-snug text-ink-3">Voice input is not available in this browser. Use Chrome or Edge to speak.</p>
      )}
      {voice.canListen && (showSettings || listening) && (
        <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2">
          {showSettings && <VoiceSettings voice={voice} />}
          {listening && (
            <span className="flex items-center gap-1.5 rounded-full border border-mint-600 bg-mint-100 px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-mint-800">
              <span className="size-1.5 animate-pulse rounded-full bg-mint-600" aria-hidden="true" />
              Listening · {resolveSttLang(voice.prefs.langOverride)}
            </span>
          )}
        </div>
      )}

      {/* Voice on the left, everything from the top: the office's floating Decisions button covers the bottom right. */}
      <div className="flex items-start gap-2">
        <div className="flex shrink-0 flex-col items-center gap-1.5">
          <button
            type="button"
            onClick={voice.toggleMic}
            disabled={!voice.canListen || pending || disabled}
            aria-label={micLabel}
            title={micLabel}
            className={`btn size-11 p-0 ${voice.phase === "idle" ? "btn-outline" : "border border-mint-600 bg-mint-100 text-mint-800"}`}
          >
            {voice.phase === "idle" ? <Mic size={18} aria-hidden="true" /> : <Square size={16} aria-hidden="true" />}
          </button>
          {voice.canListen && (
            <button
              type="button"
              onClick={() => setShowSettings((shown) => !shown)}
              aria-expanded={showSettings}
              aria-label="Voice settings"
              title="Voice settings"
              className={`btn btn-ghost size-9 min-h-9 p-0 ${showSettings ? "bg-paper" : ""}`}
            >
              <SlidersHorizontal size={15} aria-hidden="true" />
            </button>
          )}
        </div>
        <label htmlFor={id} className="sr-only">{label}</label>
        <textarea
          id={id}
          ref={inputRef}
          // Taller by default and scrollable past it, so a long message is readable while
          // it is being written instead of scrolling one line at a time.
          className="field max-h-[min(45vh,20rem)] min-h-[9.5rem] flex-1 resize-y overflow-y-auto py-3 leading-relaxed"
          rows={7}
          maxLength={MAX_MESSAGE_CHARS}
          value={message}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            voice.submit();
          }}
          placeholder={placeholder}
          disabled={disabled}
          readOnly={listening}
        />
        <button
          type="submit"
          disabled={pending || disabled || tooLong || !message.trim()}
          aria-label="Send message"
          className="btn btn-primary size-11 shrink-0 p-0"
        >
          <Send size={18} aria-hidden="true" />
        </button>
      </div>

      <p className="sr-only" role="status" aria-live="polite">{voice.announcement}</p>
    </form>
  );
}

function ConfirmSend({ voice }: { voice: VoiceChat }) {
  return (
    <div className="mb-2 rounded-xl border border-mint-200 bg-mint-50 px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] font-bold text-mint-900">Send this message?</p>
        <div className="flex items-center gap-2">
          <button type="submit" className="btn btn-sm btn-primary">
            <Check size={14} aria-hidden="true" />
            Yes, send
          </button>
          <button type="button" className="btn btn-sm btn-outline" onClick={voice.discard}>
            No, discard
          </button>
        </div>
      </div>
      <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-mint-800" aria-live="polite">
        {voice.confirmListening ? (
          <>
            <span className="relative inline-flex size-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-mint-500 opacity-75" />
              <span className="relative inline-flex size-2 rounded-full bg-mint-600" />
            </span>
            Listening for “yes” or “no”…
          </>
        ) : (
          (voice.confirmNote ?? "Tap a button — or press Esc to keep editing.")
        )}
      </p>
    </div>
  );
}

function VoiceSettings({ voice }: { voice: VoiceChat }) {
  const { prefs, changePrefs } = voice;
  return (
    <>
      <label className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-2">
        <Languages size={13} aria-hidden="true" />
        <span className="hidden min-[380px]:inline">Language</span>
        <select
          className="field h-8 min-h-8 w-auto rounded-lg px-2 py-0 text-[11px] font-semibold"
          value={prefs.langOverride}
          onChange={(event) => changePrefs({ langOverride: event.target.value as VoicePrefs["langOverride"] })}
          aria-label="Voice language"
        >
          <option value="auto">Auto ({resolveSttLang("auto")})</option>
          <option value="en">English</option>
          <option value="id">Bahasa Indonesia</option>
        </select>
      </label>
      <VoiceSwitch label="Confirm before send" checked={prefs.confirmSend} onChange={(confirmSend) => changePrefs({ confirmSend })} />
      <VoiceSwitch label="Speak replies" checked={prefs.spokenReplies} onChange={(spokenReplies) => changePrefs({ spokenReplies })} />
    </>
  );
}

function VoiceSwitch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex items-center gap-1.5 rounded-lg px-1 py-1 text-[11px] font-semibold text-ink-2 transition-colors hover:text-ink"
    >
      <span
        aria-hidden="true"
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${checked ? "bg-mint-500" : "bg-line-2"}`}
      >
        <span
          className={`inline-block size-4 transform rounded-full bg-white shadow transition-transform ${checked ? "translate-x-[18px]" : "translate-x-[2px]"}`}
        />
      </span>
      {label}
    </button>
  );
}
