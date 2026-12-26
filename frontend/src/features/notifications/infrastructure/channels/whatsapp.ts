/**
 * WhatsApp channel adapter.
 *
 * Outbound: WhatsApp Cloud API (Meta) or Twilio-style template/message send.
 * Inbound: webhook for message replies and button responses.
 *
 * Configuration from environment variables:
 *   WHATSAPP_TOKEN — required (Cloud API access token or Twilio auth token)
 *   WHATSAPP_PHONE_NUMBER_ID — required for Cloud API
 *   WHATSAPP_WEBHOOK_VERIFY_TOKEN — for webhook verification
 *   WHATSAPP_APP_SECRET — for validating inbound Cloud API signatures
 *   WHATSAPP_ENABLED — "1" to enable
 *   WHATSAPP_PROVIDER — "cloud" | "twilio" (default "cloud")
 */

import { validateHmacSha256Signature, validateSharedSecret } from "../webhook-security";
import { providerFailure, providerFetch, providerStatusError } from "./http";
import { isChannelEnabled, type ChannelConfig, type ChannelMessage, type ChannelSendResult } from "./base";
import type { RemoteChannel } from "@/shared/remote-execution";
import { envIsLiteral } from "@/platform/config/env";
import { envValue } from "@/platform/config/env";

export const channel: RemoteChannel = "whatsapp";

export const config: ChannelConfig = {
  get enabled() { return isChannelEnabled("WHATSAPP_ENABLED") && Boolean(envValue("WHATSAPP_TOKEN")); },
};

const provider = () => envIsLiteral("WHATSAPP_PROVIDER", "twilio") ? "twilio" : "cloud";

function cloudApiUrl(): string {
  return `https://graph.facebook.com/v18.0/${envValue("WHATSAPP_PHONE_NUMBER_ID") ?? ""}/messages`;
}

function twilioApiUrl(): string {
  const accountSid = envValue("TWILIO_ACCOUNT_SID") ?? "";
  return `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;
}

/**
 * Send a WhatsApp message. Returns the provider result.
 */
export async function send(
  to: string,
  message: ChannelMessage,
): Promise<ChannelSendResult> {
  if (!config.enabled) {
    return { ok: false, error: "WhatsApp channel is disabled" };
  }

  const bodyText = `${message.title}\n\n${message.body}${message.href ? `\n\nOpen: ${message.href}` : ""}`;

  try {
    if (provider() === "twilio") {
      return sendTwilio(to, bodyText);
    }
    return sendCloud(to, bodyText);
  } catch (error) {
    return {
      ok: false,
      error: providerFailure(error, "WhatsApp").error,
    };
  }
}

async function sendCloud(to: string, body: string): Promise<ChannelSendResult> {
  try {
    const res = await providerFetch(cloudApiUrl(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${envValue("WHATSAPP_TOKEN") ?? ""}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "text",
        text: { body },
      }),
    });
    const data = (await res.json()) as { error?: { message?: string } };
    if (!res.ok || data.error) {
      return { ok: false, error: providerStatusError("WhatsApp", res.status) };
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: providerFailure(error, "WhatsApp").error };
  }
}

async function sendTwilio(to: string, body: string): Promise<ChannelSendResult> {
  const auth = Buffer.from(`${envValue("TWILIO_ACCOUNT_SID") ?? ""}:${envValue("TWILIO_AUTH_TOKEN") ?? ""}`).toString("base64");
  const from = envValue("TWILIO_FROM_NUMBER") ?? "";
  try {
    const res = await providerFetch(twilioApiUrl(), {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ To: to, From: from, Body: body }),
    });
    if (!res.ok) {
      return { ok: false, error: providerStatusError("Twilio", res.status) };
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: providerFailure(error, "Twilio").error };
  }
}

/**
 * Validates a WhatsApp webhook verification token (Cloud API challenge).
 */
export function validateWebhookToken(token: string | null): boolean {
  const expected = envValue("WHATSAPP_WEBHOOK_VERIFY_TOKEN") ?? "";
  return validateSharedSecret(expected, token);
}

/** Validate Meta's HMAC-SHA256 signature over the unparsed webhook request body. */
export function validateWebhookSignature(signature: string | null, body: string): boolean {
  return validateHmacSha256Signature(envValue("WHATSAPP_APP_SECRET") ?? "", signature, body);
}
