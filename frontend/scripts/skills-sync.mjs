import { constants } from "node:fs";
import { createHash } from "node:crypto";
import { lstat, open, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { parseSkillBundle } from "@/features/delivery/infrastructure/skills/frontmatter";
import { isSkillSlug } from "@/features/knowledge";
import { MAX_SKILL_RESOURCE_BYTES, MAX_SKILL_RESOURCES, SKILL_RESOURCE_KINDS, validateSkillResourcePath } from "@/features/delivery/infrastructure/skills/sync";
import { TOOLS } from "@/ai/tools/registry";

/** Bounded recursive walk: depth ≤ 3, at most MAX_SKILL_RESOURCES files per skill, O_NOFOLLOW. */
async function scanResources(base, slug) {
  const files = [];
  async function walk(dir, relative, depth) {
    if (depth > 3) throw new Error(`Resource tree too deep for ${slug}: ${relative}`);
    const entries = await readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name.includes("\0") || entry.name.includes("\\")) continue;
      const child = join(dir, entry.name);
      const childRelative = `${relative}/${entry.name}`;
      const info = await lstat(child);
      if (info.isSymbolicLink()) continue;
      if (info.isDirectory()) { await walk(child, childRelative, depth + 1); continue; }
      if (!info.isFile() || info.size > MAX_SKILL_RESOURCE_BYTES) continue;
      if (files.length >= MAX_SKILL_RESOURCES) throw new Error(`Too many resource files for ${slug}.`);
      const handle = await open(child, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const data = Buffer.alloc(Math.min(info.size + 1, MAX_SKILL_RESOURCE_BYTES + 1));
        const { bytesRead } = await handle.read(data, 0, data.length, 0);
        if (bytesRead > MAX_SKILL_RESOURCE_BYTES) continue;
        // Bundled resources are stored as UTF-8 text; anything else is skipped, never guessed.
        let contentText;
        try { contentText = new TextDecoder("utf-8", { fatal: true }).decode(data.subarray(0, bytesRead)); }
        catch { continue; }
        const kind = relative.split("/")[0];
        if (!validateSkillResourcePath(childRelative, kind)) throw new Error(`Invalid resource path for ${slug}: ${childRelative}`);
        files.push({
          relativePath: childRelative,
          kind,
          contentText,
          contentSha256: createHash("sha256").update(contentText, "utf8").digest("hex"),
          byteLength: Buffer.byteLength(contentText, "utf8"),
        });
      } finally { await handle.close(); }
    }
  }
  for (const kind of SKILL_RESOURCE_KINDS) {
    const dir = join(base, slug, kind);
    let info;
    try { info = await lstat(dir); } catch { continue; }
    if (!info.isDirectory() || info.isSymbolicLink()) continue;
    await walk(dir, kind, 1);
  }
  return files;
}

async function main() {
  const { values } = parseArgs({ options: { check: { type: "boolean" }, force: { type: "boolean" }, reason: { type: "string" } } });
  if ((values.check && (values.force || values.reason)) || (!!values.force !== !!values.reason?.trim())) throw new Error("Use --check or pair --force with --reason.");
  const registered = new Set(TOOLS.map(({ name }) => name));
  const repo = fileURLToPath(new URL("../", import.meta.url));
  const base = join(repo, ".agents", "skills");
  for (const dir of [join(repo, ".agents"), base]) {
    const info = await lstat(dir);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("Expected a repository skill directory.");
  }
  const bundles = [];
  const resources = {};
  for (const entry of (await readdir(base, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || !isSkillSlug(entry.name)) throw new Error("Invalid skill directory entry.");
    const path = join(base, entry.name, "SKILL.md");
    if (!(await lstat(path)).isFile()) throw new Error(`Invalid bundle file for ${entry.name}.`);
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > 144000) throw new Error(`Invalid bundle file for ${entry.name}.`);
      const data = Buffer.alloc(144001);
      let size = 0;
      while (size < data.length) {
        const { bytesRead } = await handle.read(data, size, data.length - size, size);
        if (!bytesRead) break;
        size += bytesRead;
      }
      if (size > 144000) throw new Error(`Oversized bundle for ${entry.name}.`);
      try { bundles.push(parseSkillBundle(entry.name, new TextDecoder("utf-8", { fatal: true }).decode(data.subarray(0, size)), registered)); }
      catch { throw new Error(`Invalid bundle for ${entry.name}.`); }
    } finally { await handle.close(); }
    resources[entry.name] = await scanResources(base, entry.name);
  }
  if (values.check) { console.log(`Validated ${bundles.length} skill bundle(s) and ${Object.values(resources).reduce((sum, files) => sum + files.length, 0)} resource file(s).`); return; }
  const { syncSkillBundles } = await import("@/features/delivery/infrastructure/skills/sync");
  const { client } = await import("@/platform/db/client");
  try { console.log(JSON.stringify(await syncSkillBundles(bundles, { ...values, resources }))); }
  finally { await client.close(); }
}

try { await main(); } catch (error) {
  console.error(`Skill sync failed: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exitCode = 1;
}
