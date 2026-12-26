import { parseChatContent } from "@/features/chat";;
import type { ChatMessageDTO } from "../domain/chat-dto";
import { LANGUAGE_CHOICES, resolveSttLang, type LanguageOverride } from "./voice";

/** The fields of a saved reply that decide what is read aloud. */
export type SpokenReply = Pick<ChatMessageDTO, "id" | "content" | "verifiedActions" | "verifiedDecisions">;

export interface SpeechPart {
  text: string;
  lang: string;
}

/** A reply read automatically stops after about this much; the Listen button reads all of it. */
export const AUTO_READ_MAX_CHARS = 600;

/** Chrome cuts its online voices off after about 15 seconds of one utterance, so speech is queued in parts. */
const PART_MAX_CHARS = 160;
/** Where a sentence longer than a part may break: after a clause, else at a space, else anywhere. */
const BREAK_RE = new RegExp(
  `.{1,${PART_MAX_CHARS - 1}}[,;:—](?:\\s+|$)|.{1,${PART_MAX_CHARS}}(?:\\s+|$)|\\S{${PART_MAX_CHARS}}`,
  "g",
);

/** A line holding nothing but `[[…]]` markers is a row of buttons, not part of the answer. */
const BUTTON_LINE_RE = /^[ \t]*(?:\[\[[^\]\n]{1,200}\]\][ \t]*)+$/gm;

function linkName(href: string): string {
  return href.startsWith("/") ? "link" : new URL(href).hostname.replace(/^www\./, "");
}

/** What a person would read out: labels instead of links and markers, and no Markdown punctuation. */
export function speakableText(reply: SpokenReply): string {
  const content = reply.content.replace(BUTTON_LINE_RE, "");
  return parseChatContent(content, reply.verifiedActions, reply.verifiedDecisions)
    .segments.map((segment) => {
      if (segment.kind === "text") return segment.text;
      if (segment.kind === "decision") return "";
      return segment.kind === "link" && segment.label === segment.href ? linkName(segment.href) : segment.label;
    })
    .join("")
    .replace(/```[\s\S]*?(?:```|$)/g, "\n")
    .replace(/\[\[[^\]\n]{0,200}\]\]/g, "")
    .split("\n")
    .map((line) =>
      line
        .replace(/^\s*(?:[-*•>]|#{1,6})\s+/, "")
        .replace(/[*`~]+/g, "")
        .replace(/_+/g, " ")
        .replace(/\s*\|\s*/g, ", ")
        .replace(/^, |, $/g, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((line) => /[\p{L}\p{N}]/u.test(line))
    .map((line) => (/[.!?…:;,]$/.test(line) ? line : `${line}.`))
    .join(" ");
}

/** Splits at sentence ends, then packs short neighbours together so the reading does not stutter. */
export function splitForSpeech(text: string): string[] {
  const parts: string[] = [];
  for (const sentence of text.split(/(?<=[.!?…])\s+/)) {
    const pieces = sentence.length > PART_MAX_CHARS ? (sentence.match(BREAK_RE) ?? []) : [sentence];
    for (const piece of pieces.map((raw) => raw.trim()).filter(Boolean)) {
      const last = parts.length - 1;
      if (last >= 0 && parts[last].length + piece.length < PART_MAX_CHARS) parts[last] += ` ${piece}`;
      else parts.push(piece);
    }
  }
  return parts;
}

/** Everyday words that tell the two workspace languages apart; names and jargon do not. */
const COMMON_WORDS = {
  en: new Set("the and of to is are for with this that these those by at it its i my you your our not from have has been there here which what when who about against need each they their can".split(" ")),
  id: new Set("yang dan di ke dari untuk dengan ini itu adalah tidak ada akan sudah belum sedang pada dalam oleh atau juga bisa saya anda kami kita semua berikut".split(" ")),
};

/**
 * The language to read a reply in, so an Indonesian answer is not read with an English voice or the
 * other way round. A reply that gives no hint keeps the person's own voice language.
 */
export function replyLang(text: string, override: LanguageOverride): string {
  const own = resolveSttLang(override);
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const count = (code: "en" | "id") => words.filter((word) => COMMON_WORDS[code].has(word)).length;
  const lead = count("id") - count("en");
  // A third language shares a few of these words, so overruling one takes a clear share of the text.
  const needed = /^(en|id)\b/i.test(own) ? 1 : words.length * 0.2;
  if (!lead || Math.abs(lead) < needed) return own;
  const code = lead > 0 ? "id" : "en";
  return own.toLowerCase().startsWith(code) ? own : LANGUAGE_CHOICES[code];
}

/** The queue that reads a reply aloud. `maxChars` ends it after the last part that fits. */
export function speechParts(reply: SpokenReply, override: LanguageOverride, maxChars = Infinity): SpeechPart[] {
  const text = speakableText(reply);
  const lang = replyLang(text, override);
  const parts: SpeechPart[] = [];
  let used = 0;
  for (const part of splitForSpeech(text)) {
    used += part.length;
    if (used > maxChars) break;
    parts.push({ text: part, lang });
  }
  return parts;
}
