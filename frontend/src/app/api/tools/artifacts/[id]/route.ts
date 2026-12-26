import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { staffApiAccess } from "@/app/api/helpers/staff-access";
import { getArtifactsDir } from "@/ai/tools/adapters/media";

const ARTIFACT_ID_RE = /^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp|svg|mp4)$/;

const MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
  mp4: "video/mp4",
};

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const gate = await staffApiAccess();
  if (!gate.ok) return gate.response;

  const { id } = await context.params;
  if (!ARTIFACT_ID_RE.test(id)) {
    return NextResponse.json({ error: "Invalid artifact id" }, { status: 400 });
  }

  const ext = id.split(".").pop()!.toLowerCase();
  const mimeType = MIME_BY_EXT[ext] ?? "application/octet-stream";
  const filePath = path.join(getArtifactsDir(), id);

  try {
    const info = await lstat(filePath);
    if (info.isSymbolicLink() || !info.isFile() || info.size > 8 * 1024 * 1024) throw new Error("Unsafe artifact");
    const handle = await open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    let data: Buffer;
    try {
      const opened = await handle.stat();
      if (!opened.isFile() || opened.size > 8 * 1024 * 1024) throw new Error("Unsafe artifact");
      data = Buffer.alloc(opened.size + 1);
      let count = 0;
      while (count < data.length) {
        const read = await handle.read(data, count, data.length - count, null);
        if (!read.bytesRead) break;
        count += read.bytesRead;
      }
      if (count > opened.size) throw new Error("Unsafe artifact");
      data = data.subarray(0, count);
    } finally { await handle.close(); }
    const url = new URL(request.url);
    // SVG is always a sandboxed download, never active inline content on the application origin.
    const download = ext === "svg" || url.searchParams.get("download") === "1";
    const disposition = download ? `attachment; filename="${id}"` : `inline; filename="${id}"`;

    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: {
        "content-type": mimeType,
        "content-disposition": disposition,
        "cache-control": "private, no-store, max-age=0",
        "x-content-type-options": "nosniff",
        "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'",
      },
    });
  } catch {
    return NextResponse.json({ error: "Artifact not found" }, { status: 404 });
  }
}
