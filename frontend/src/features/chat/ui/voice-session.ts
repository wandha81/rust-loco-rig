import { AUTO_READ_MAX_CHARS, speechParts, type SpeechPart, type SpokenReply } from "./speech-text";
import {
  DEFAULT_VOICE_PREFS,
  LANGUAGE_CHOICES,
  MAX_MESSAGE_CHARS,
  canSpeak,
  getSpeechRecognitionCtor,
  joinTranscript,
  parseConfirmAnswer,
  resolveSttLang,
  type SpeechRecognitionInstance,
  type VoicePhase,
  type VoicePrefs,
} from "./voice";

/** What a chat panel lends its voice session; read when it is needed, never copied. */
export interface VoicePanel {
  draft: string;
  setDraft: (text: string) => void;
  /** Posts a message. Resolves to the saved reply, or null when nothing was sent. */
  send: (text: string) => Promise<SpokenReply | null>;
  prefs: VoicePrefs;
}

export interface VoiceState {
  phase: VoicePhase;
  /** Words heard so far this turn. Shown after the draft, but not part of it yet. */
  heard: string;
  confirmListening: boolean;
  /** Replaces the default hint under "Send this message?". */
  confirmNote: string | null;
  /** The reply being read aloud. */
  speakingId: number | null;
  notice: string | null;
  error: string | null;
  /** The latest change, for the screen-reader live region. */
  announcement: string;
}

const IDLE: VoiceState = {
  phase: "idle",
  heard: "",
  confirmListening: false,
  confirmNote: null,
  speakingId: null,
  notice: null,
  error: null,
  announcement: "",
};

const NO_PANEL: VoicePanel = { draft: "", setDraft: () => {}, send: async () => null, prefs: DEFAULT_VOICE_PREFS };
const KEPT = "Not sent — the message stays in the box so you can edit or send it.";
const READBACK_MAX_CHARS = 140;

const inEnglish = (text: string): SpeechPart => ({ text, lang: LANGUAGE_CHOICES.en });

/** What to tell the person when the microphone failed; null when there is nothing to fix. */
function micProblem(code: string): string | null {
  if (!code || code === "aborted" || code === "no-speech") return null;
  if (code === "not-allowed" || code === "service-not-allowed") {
    return window.isSecureContext === false
      ? "Voice input only works over HTTPS or on localhost. You can keep typing."
      : "Voice input needs microphone access. Allow the mic in the browser, or keep typing.";
  }
  if (code === "audio-capture") return "No microphone was found on this device. You can keep typing.";
  if (code === "network") return "The voice service is unavailable right now — you can keep typing.";
  return "Voice input had a problem. You can keep typing.";
}

/**
 * The voice of one chat panel: a microphone turn, the optional yes/no check before sending, and
 * reading replies aloud. It is free of React so every path can be tested with a fake browser.
 *
 *   idle → listening → confirming? → (message sent) → speaking? → idle
 *
 * Browsers report speech events late: after a stop, an abort or the start of something newer.
 * `mic` and `speech` hold what is current, and an event from anything else is ignored.
 */
export function createVoiceSession() {
  let state = IDLE;
  let panel = NO_PANEL;
  let mic: SpeechRecognitionInstance | null = null;
  let speech: SpeechSynthesisUtterance[] = [];
  /** Changes with every message and conversation switch, so an answer to an older one is not read. */
  let turn = 0;
  let typedDraft = "";
  let askedAgain = false;
  const listeners = new Set<() => void>();

  function set(next: Partial<VoiceState>) {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
  }

  /** Stops the microphone and any speech, then goes idle showing `next`. */
  function settle(next: Partial<VoiceState> = {}) {
    const held = mic;
    mic = null; // before abort(), so its closing events are already stale
    held?.abort();
    silence();
    set({ ...IDLE, ...next });
  }

  function silence() {
    if (speech.length) window.speechSynthesis.cancel();
    speech = [];
  }

  function say(parts: SpeechPart[], onDone: (failed: boolean) => void) {
    silence();
    if (!canSpeak() || !parts.length) return onDone(false);
    const run = parts.map(({ text, lang }) => Object.assign(new SpeechSynthesisUtterance(text), { lang }));
    const finish = (failed: boolean) => {
      if (speech !== run) return;
      silence(); // after an error the rest of the queue is still waiting
      onDone(failed);
    };
    // Something else on the page cancelling speech is a stop, not a fault.
    for (const utterance of run) utterance.onerror = ({ error }) => finish(error !== "interrupted" && error !== "canceled");
    run[run.length - 1].onend = () => finish(false);
    speech = run; // holding them also stops Chrome from collecting an utterance before its end event
    for (const utterance of run) window.speechSynthesis.speak(utterance);
  }

  /** Opens the microphone for one utterance; the browser closes it after a silence or on stop(). */
  function openMic(onWords: (all: string) => void, onEnd: (final: string, all: string, problem: string) => void) {
    const Recognition = getSpeechRecognitionCtor();
    if (!Recognition) return;
    const recognition = new Recognition();
    recognition.lang = resolveSttLang(panel.prefs.langOverride);
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    let final = "";
    let all = "";
    let problem = "";
    recognition.onresult = ({ results }) => {
      if (mic !== recognition) return;
      // The list always holds the whole utterance, so rebuilding it cannot repeat words.
      final = "";
      let interim = "";
      for (let i = 0; i < results.length; i += 1) {
        const words = results[i][0]?.transcript ?? "";
        if (results[i].isFinal) final = joinTranscript(final, words);
        else interim = joinTranscript(interim, words);
      }
      all = joinTranscript(final, interim);
      onWords(all);
    };
    recognition.onerror = ({ error }) => {
      problem = error;
    };
    const finish = () => {
      if (mic !== recognition) return;
      mic = null;
      onEnd(final, all, problem);
    };
    recognition.onend = finish;
    mic = recognition;
    try {
      recognition.start();
    } catch {
      problem = "start-failed"; // no end event follows a start that never happened
      finish();
    }
  }

  function startListening() {
    if (!getSpeechRecognitionCtor()) return; // fail closed: the disabled button already explains why
    settle({ phase: "listening", announcement: "Listening…" });
    openMic(
      (all) => set({ heard: all }),
      (final, all, problem) => {
        const message = joinTranscript(panel.draft, all);
        if (!all) {
          settle({
            error: micProblem(problem),
            notice: problem === "no-speech" ? "I didn't hear anything. Tap the mic to try again." : null,
            announcement: "Stopped listening.",
          });
        } else if (final !== all || problem || message.length > MAX_MESSAGE_CHARS) {
          // Cut off before the browser was sure of the words, or too long: keep it, but do not send it.
          panel.setDraft(message);
          settle({ error: micProblem(problem), announcement: "Not sent. What you said is in the message box." });
        } else if (panel.prefs.confirmSend) {
          askBeforeSending(message);
        } else {
          void post(message);
        }
      },
    );
  }

  function askBeforeSending(message: string) {
    typedDraft = panel.draft;
    askedAgain = false;
    panel.setDraft(message); // visible and editable: Yes sends the box as it is then
    settle({ phase: "confirming", announcement: "Confirm send. Say yes or no, or use the buttons." });
    const readback = { text: message.slice(0, READBACK_MAX_CHARS), lang: resolveSttLang(panel.prefs.langOverride) };
    say([inEnglish("You said:"), readback, inEnglish("Send?")], listenForAnswer);
  }

  function listenForAnswer() {
    set({ confirmListening: true });
    openMic(
      () => {},
      (final, _all, problem) => {
        set({ confirmListening: false });
        const answer = parseConfirmAnswer(final);
        if (answer === "yes") submit();
        else if (answer === "no") discard();
        else if (!final) set({ confirmNote: problem ? "I couldn't hear you — tap Yes or No." : null });
        else if (askedAgain) {
          set({ confirmNote: "I couldn't catch that. Tap Yes or No.", announcement: "Voice confirm not understood. Use the buttons." });
        } else {
          askedAgain = true;
          set({ confirmNote: "Sorry, I didn't catch that — say yes or no.", announcement: "Please say yes or no." });
          say([inEnglish("Sorry — was that a yes or a no?")], listenForAnswer);
        }
      },
    );
  }

  /** Sends a spoken message, then reads the answer out unless the person has moved on. */
  async function post(message: string) {
    panel.setDraft(message); // stays in the box if the panel refuses it
    settle();
    const sending = panel.send(message); // calls end() on its way out, so compare turns from here
    const sent = turn;
    set({ announcement: "Sending your message." }); // not sooner: end() clears it
    const reply = await sending;
    if (reply && sent === turn && state.phase === "idle" && panel.prefs.spokenReplies) read(reply, AUTO_READ_MAX_CHARS);
  }

  function read(reply: SpokenReply, maxChars?: number) {
    const parts = speechParts(reply, panel.prefs.langOverride, maxChars);
    if (!parts.length) return settle({ notice: "There is nothing to read aloud in this reply." });
    settle({ phase: "speaking", speakingId: reply.id, announcement: "Reading the reply aloud." });
    say(parts, (failed) => settle(failed ? { error: "Read-aloud did not work in this browser. The full reply is on screen." } : {}));
  }

  /** Esc, or the mic button mid-turn: stops without sending and keeps the words. False when idle. */
  function cancel(): boolean {
    const { phase, heard } = state;
    if (phase === "idle") return false;
    if (heard) panel.setDraft(joinTranscript(panel.draft, heard));
    if (phase === "confirming") settle({ notice: KEPT, announcement: KEPT });
    else if (phase === "speaking") settle({ announcement: "Stopped reading aloud." });
    else settle({ announcement: heard ? "Listening cancelled. What you said is in the message box." : "Listening cancelled." });
    return true;
  }

  /** "No, discard": the spoken words go, whatever was typed before them stays. */
  function discard() {
    if (state.phase !== "confirming") return;
    panel.setDraft(typedDraft);
    settle({ notice: "Not sent.", announcement: "Not sent." });
  }

  /** The Send button, Enter and "Yes, send": what the box shows is what goes out, exactly once. */
  function submit() {
    const message = joinTranscript(panel.draft, state.heard);
    if (!message || message.length > MAX_MESSAGE_CHARS) return;
    if (state.phase === "listening" || state.phase === "confirming") void post(message);
    else void panel.send(message);
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    connect(next: VoicePanel) {
      panel = next;
    },
    toggleMic() {
      if (state.phase === "listening") mic?.stop(); // the browser delivers the last words, then ends
      else if (!cancel()) startListening();
    },
    toggleRead(reply: SpokenReply) {
      const stopping = state.speakingId === reply.id;
      cancel();
      if (!stopping) read(reply);
    },
    submit,
    discard,
    cancel,
    /** Something else took over: another message, another conversation, a closed panel. */
    end() {
      turn += 1;
      settle();
    },
  };
}
