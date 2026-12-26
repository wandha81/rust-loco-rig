import Link from "next/link";
import { parseChatContent } from "@/features/chat";;
import type { ChatMessageDTO } from "@/features/chat";

type Props = Pick<ChatMessageDTO, "content" | "verifiedActions" | "verifiedDecisions">;

/** Employee-facing text rendering; decisions are informational, never actionable here. */
export function EmployeeChatContent({ content, verifiedActions, verifiedDecisions }: Props) {
  const { segments } = parseChatContent(content, verifiedActions, verifiedDecisions);
  return <>{segments.map((segment, index) => {
    if (segment.kind === "link") {
      const className = "font-medium text-accent underline decoration-accent/50 underline-offset-2 hover:decoration-accent";
      return segment.href.startsWith("/") ? (
        <Link key={index} href={segment.href} className={className}>{segment.label}</Link>
      ) : (
        <a key={index} href={segment.href} target="_blank" rel="noopener noreferrer nofollow" className={className}>
          {segment.label}
        </a>
      );
    }
    if (segment.kind === "action") {
      return <Link key={index} href={segment.href} title={segment.hint}
        className="mx-0.5 inline-flex items-center gap-1 rounded-full border border-mint-300 bg-mint-50 px-2 py-0.5 align-baseline text-[12px] font-semibold text-mint-800 hover:bg-mint-100">
        {segment.label}
      </Link>;
    }
    if (segment.kind === "decision") {
      const approved = segment.decision === "approved";
      return <span key={index}
        className={`mx-0.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 align-baseline text-[12px] font-semibold ${
          approved ? "border-mint-300 bg-mint-50 text-mint-800" : "border-clay-300 bg-clay-50 text-clay-800"
        }`}>
        {approved ? "Approved" : "Rejected"}: {segment.toolName}
      </span>;
    }
    return <span key={index}>{segment.text}</span>;
  })}</>;
}
