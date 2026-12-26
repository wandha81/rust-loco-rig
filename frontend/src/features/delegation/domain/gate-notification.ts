export interface GateNotificationRecipient {
  channel: "email" | "telegram";
  ref: string;
}

export function parseGateNotificationRecipients(input: {
  emails?: string;
  telegramChatIds?: string;
}): GateNotificationRecipient[] {
  const recipients: GateNotificationRecipient[] = [];
  const seen = new Set<string>();
  for (const raw of (input.emails ?? "").split(/[,;\s]+/)) {
    const ref = raw.trim().toLowerCase();
    const key = `email:${ref}`;
    if (!ref || ref.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ref) || seen.has(key)) continue;
    recipients.push({ channel: "email", ref });
    seen.add(key);
  }
  for (const raw of (input.telegramChatIds ?? "").split(/[,;\s]+/)) {
    const ref = raw.trim();
    const key = `telegram:${ref}`;
    // Only explicitly configured private numeric chats; no group/channel broadcast defaults.
    if (!/^[1-9]\d{0,19}$/.test(ref) || !Number.isSafeInteger(Number(ref)) || seen.has(key)) continue;
    recipients.push({ channel: "telegram", ref });
    seen.add(key);
  }
  return recipients;
}

export function gateNotificationCopy(projectCode: string): { title: string; body: string } {
  const code = /^[A-Z][A-Z0-9]{1,7}$/.test(projectCode) ? projectCode : "your project";
  return {
    title: "Kickoff approval required",
    body: `A kickoff document for project ${code} is waiting for review. Open RIMORA to approve or reject.`,
  };
}
