/**
 * Discord channel adapter.
 *
 * Outbound: webhook `POST` with embed messages and button components for
 * approval requests.
 *
 * Inbound: Discord interactions endpoint for button clicks.
 *
 * Configuration from environment variables:
 *   DISCORD_WEBHOOK_URL — required for outbound
 *   DISCORD_ENABLED — "1" to enable
 *   DISCORD_PUBLIC_KEY — required for verifying interaction signatures
 *   DISCORD_APPLICATION_ID — required for interaction validation
 */

import { isChannelEnabled, type ChannelConfig, type ChannelMessage, type ChannelSendResult } from "./base";
import { verifyDiscordInteractionSignature as verifyDiscordSignature } from "../webhook-security";
import type { RemoteChannel } from "@/shared/remote-execution";
import { providerFailure, providerFetch, providerStatusError } from "./http";
import { envValue } from "@/platform/config/env";

export const channel: RemoteChannel = "discord";

export const config: ChannelConfig = {
  get enabled() { return isChannelEnabled("DISCORD_ENABLED") && Boolean(envValue("DISCORD_WEBHOOK_URL")); },
};

/**
 * Send a message to a Discord webhook. Returns the provider result.
 */
export async function send(
  channelId: string,
  message: ChannelMessage,
): Promise<ChannelSendResult> {
  if (!config.enabled) {
    return { ok: false, error: "Discord channel is disabled" };
  }

  const embed = {
    title: message.title,
    description: message.body,
    color: 0x5865f2,
    ...(message.href ? { url: message.href } : {}),
  };

  const components = message.actions
    ? [
        {
          type: 1, // ACTION_ROW
          components: [
            {
              type: 2, // BUTTON
              style: 3, // SUCCESS
              label: "Approve",
              custom_id: `approve:${message.actions.approve}`,
            },
            {
              type: 2,
              style: 4, // DANGER
              label: "Reject",
              custom_id: `reject:${message.actions.reject}`,
            },
          ],
        },
      ]
    : [];

  try {
    const res = await providerFetch(envValue("DISCORD_WEBHOOK_URL") ?? "", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: `<@${channelId}>`,
        embeds: [embed],
        components,
      }),
    });
    if (!res.ok) {
      return { ok: false, error: providerStatusError("Discord", res.status) };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: providerFailure(error, "Discord").error,
    };
  }
}

/** Verify Discord's Ed25519 signature over the timestamp and untouched request body. */
export async function verifyInteractionSignature(signature: string, timestamp: string, body: string): Promise<boolean> {
  return verifyDiscordSignature(envValue("DISCORD_PUBLIC_KEY") ?? "", signature, timestamp, body);
}

/** Parse a bounded opaque callback reference from a Discord button custom_id. */
export function parseCustomId(customId: string): { kind: "approve" | "reject"; reference: string } | null {
  const match = /^(approve|reject):([A-Za-z0-9_-]{32,80})$/.exec(customId);
  if (!match) return null;
  return { kind: match[1] as "approve" | "reject", reference: match[2] };
}
