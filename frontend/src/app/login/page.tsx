import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import LoginForm from "@/features/identity/ui/LoginForm";
import { getWorkspaceLoginBranding, WORKSPACE_INITIAL_PASSWORD_ERROR } from "@/features/identity";
import { getSession } from "@/features/identity";
import { isAuthDisabled, safeNextPath } from "@/platform/auth/session-rules";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Workspace sign-in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  // Path-only, same-origin destination. The approval bearer is never part of `next`.
  const next = safeNextPath((await searchParams).next);

  if (isAuthDisabled()) {
    return (
      <main className="min-h-dvh bg-paper px-4 py-10 sm:grid sm:place-items-center sm:px-6">
        <section className="card mx-auto w-full max-w-md p-6 sm:p-8">
          <Image
            src="/rimora-logo.png"
            alt="RIMORA"
            width={1200}
            height={800}
            className="mb-6 w-full rounded-2xl"
            priority
          />
          <p className="eyebrow">RIMORA · Unauthenticated demo</p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight">Authentication is disabled</h1>
          <p role="status" aria-live="polite" className="mt-4 rounded-xl border border-clay-300 bg-clay-100 px-4 py-3 text-sm leading-relaxed text-clay-900">
            Demo mode — role and CEO gates are advisory. Do not use this mode with real or private data. Clean starts, audit/AI-call archiving and retention-policy changes, and enabling AI body capture are unavailable. No staff session or account identity is active.
          </p>
          <Link href={next ?? "/"} className="btn btn-primary mt-5 w-full justify-center">Open the demo workspace</Link>
        </section>
      </main>
    );
  }

  const session = await getSession();
  if (session && !session.mustChangePassword) redirect(next ?? "/");
  const branding = await getWorkspaceLoginBranding();

  return (
    <main className="min-h-dvh bg-paper px-4 py-10 sm:grid sm:place-items-center sm:px-6">
      <section className="card mx-auto w-full max-w-md p-6 sm:p-8">
        <Image
          src="/rimora-logo.png"
          alt="RIMORA"
          width={1200}
          height={800}
          className="w-full rounded-2xl"
          priority
        />
        <p className="eyebrow mt-6">RIMORA · Workspace access</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight">
          {session?.mustChangePassword ? "Set your permanent sign-in" : "Sign in to the workspace"}
        </h1>
        <p className="mt-3 text-[14px] leading-relaxed text-ink-2">
          One shared workspace login is enabled. The enterprise name, username and password are checked together.
        </p>
        {branding.ok ? (
          <LoginForm
            enterpriseName={branding.enterpriseName}
            username={branding.username}
            mustChangePassword={Boolean(session?.mustChangePassword)}
            next={next}
          />
        ) : (
          <p role="alert" className="mt-6 rounded-xl bg-clay-100 px-4 py-3 text-sm text-clay-800">{branding.error}</p>
        )}
        {!branding.ok && branding.error === WORKSPACE_INITIAL_PASSWORD_ERROR && (
          <p className="mt-5 border-t border-line pt-4 text-[12px] leading-relaxed text-ink-3">
            Set <code className="font-mono text-[12px]">WORKSPACE_INITIAL_PASSWORD</code> on the server, restart, and reload this page. It is used only to create the initial operator account and is never logged; sign-in requires replacing it with a permanent password. Remove the environment value after provisioning.
          </p>
        )}
      </section>
    </main>
  );
}
