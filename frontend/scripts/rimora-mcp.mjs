// Stdio MCP server entrypoint. MCP protocol messages use stdout; diagnostics go to stderr only.
process.env.DOTENV_CONFIG_QUIET ??= "true";
await import("dotenv/config");

const VALID_SCOPES = new Set(["all", "rimora", "github", "jira", "google_drive"]);

function parseScope(argv) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--scope" && argv[i + 1]) return argv[i + 1];
    if (arg.startsWith("--scope=")) return arg.slice("--scope=".length);
  }
  return process.env.MCP_SERVER_SCOPE || "all";
}

const rawScope = parseScope(process.argv.slice(2)).trim().toLowerCase();
const scope = VALID_SCOPES.has(rawScope) ? rawScope : null;

if (!scope) {
  process.stderr.write("Invalid MCP scope. Use --scope all | rimora | github | jira | google_drive.\n");
  process.exitCode = 2;
} else {
  try {
    const { startMcpStdioFromEnvironment } = await import("@/features/tooling/infrastructure/mcp-stdio");
    await startMcpStdioFromEnvironment({ scope });
  } catch {
    process.stderr.write(`RIMORA MCP stdio server (${scope}) could not start. Check MCP_AUTH_SECRET, MCP_AGENT_TOKEN, the database and the selected bot.\n`);
    process.exitCode = 1;
  }
}
