import "server-only";
import path from "node:path";
import { envValue } from "@/platform/config/env";

/**
 * The single source of truth for the toolspace root — the directory the
 * `files.*` and `cli.run` tools (and therefore the internal MCP surface that
 * exposes them) are confined to.
 *
 * `TOOLSPACE_ROOT` overrides it (relative values resolve against the app's
 * working directory, absolute values are used as-is, e.g. a Docker volume
 * mount). When the variable is unset or blank, the default is `./toolspace`
 * under the app working directory — never the wider application tree, so a
 * deployment that forgets the variable still confines tools to the sandbox
 * directory instead of the filesystem root or the project working tree.
 */
export const TOOLSPACE_ROOT_ENV = "TOOLSPACE_ROOT";
export const DEFAULT_TOOLSPACE_DIR = "toolspace";

export function resolveToolspaceRoot(): string {
  const configured = envValue("TOOLSPACE_ROOT")?.trim();
  return path.resolve(
    /* turbopackIgnore: true */ configured || path.join(/* turbopackIgnore: true */ process.cwd(), DEFAULT_TOOLSPACE_DIR),
  );
}
