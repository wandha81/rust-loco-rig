"use client";

import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { DEFAULT_VOICE_PREFS, canSpeak, getSpeechRecognitionCtor, loadVoicePrefs, saveVoicePrefs, type VoicePrefs } from "./voice";
import { createVoiceSession, type VoicePanel } from "./voice-session";

/** One copy for the whole tab. The server renders the defaults, then the saved choices take over. */
let savedPrefs: VoicePrefs | null = null;
const prefsListeners = new Set<() => void>();
const readPrefs = () => (savedPrefs ??= loadVoicePrefs());

function subscribePrefs(listener: () => void) {
  prefsListeners.add(listener);
  return () => {
    prefsListeners.delete(listener);
  };
}

const neverChanges = () => () => {};
/** The server cannot know what the browser supports: null until the page runs, so nothing is ruled out early. */
const unknown = () => null;

export type VoiceChat = ReturnType<typeof useVoiceChat>;

/**
 * Gives a chat panel its voice: pass the draft and `send`, render `ChatComposer` and a `ListenButton`
 * per reply. `send` must call `end()` once it accepts a message, and so must anything that changes the
 * conversation, so the microphone and read-aloud never outlive what they belong to.
 */
export function useVoiceChat(panel: Omit<VoicePanel, "prefs">) {
  const [session] = useState(createVoiceSession);
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);
  const prefs = useSyncExternalStore(subscribePrefs, readPrefs, () => DEFAULT_VOICE_PREFS);
  const canListen = useSyncExternalStore(neverChanges, () => Boolean(getSpeechRecognitionCtor()), unknown);
  const canRead = useSyncExternalStore(neverChanges, canSpeak, unknown);

  // After every render, before anything else can happen: a spoken "yes" must send the text on screen.
  useLayoutEffect(() => session.connect({ ...panel, prefs }));

  useEffect(() => {
    // Captured ahead of the page's own Esc: one press ends the voice turn, only the next closes the chat.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !session.cancel()) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      session.end();
    };
  }, [session]);

  function changePrefs(change: Partial<VoicePrefs>) {
    savedPrefs = { ...prefs, ...change };
    saveVoicePrefs(savedPrefs);
    prefsListeners.forEach((listener) => listener());
    if (change.spokenReplies === false && state.phase === "speaking") session.cancel();
  }

  const { toggleMic, toggleRead, submit, discard, end } = session;
  return { ...state, prefs, changePrefs, canListen, canRead, toggleMic, toggleRead, submit, discard, end };
}
