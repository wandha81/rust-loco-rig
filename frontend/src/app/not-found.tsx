import Link from "next/link";

export default function NotFound() {
  return (
    <div className="grid min-h-[70dvh] place-items-center px-6 py-16">
      <div className="card max-w-md p-8 text-center">
        <p className="eyebrow">Not found</p>
        <h1 className="mt-3 font-display text-2xl font-bold tracking-tight">This page does not exist</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-2">
          The address may be mistyped, or the page may have moved. Your records are unchanged.
        </p>
        <Link href="/" className="btn btn-primary mt-6">
          Back to the office
        </Link>
      </div>
    </div>
  );
}
