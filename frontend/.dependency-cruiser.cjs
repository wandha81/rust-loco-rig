// Resolve first: a relative import, a dynamic import and an @/ alias must obey the same boundary.
const business = "^src/(shared/|features/[^/]+/(domain|application)/)";
const persistence = "^(src/platform/db/|node_modules/(drizzle-orm|@libsql/client)/)";

// Start with warnings. scripts/architecture/check.mjs permits only the measured edges, not a count.
const forbid = (name, from, to, severity = "warn") => ({ name, severity, from: { path: from }, to });

module.exports = {
  forbidden: [
    forbid("unresolved", "^src/", { couldNotResolve: true }, "error"),
    forbid("no-circular", "^src/", { circular: true }),
    forbid("platform-not-up", "^src/platform/", { path: "^src/(features|app|components|ai)/" }),
    forbid("features-not-up", "^src/(features|ai)/", { path: "^src/app/" }, "error"),
    {
      name: "db-boundary",
      severity: "warn",
      from: { path: "^src/", pathNot: "^src/(platform/db/|features/[^/]+/infrastructure/)" },
      to: { path: persistence },
    },
    // Dependency-cruiser resolves node:fs to fs, so check the dependency type as well as packages.
    forbid("business-no-node", business, { dependencyTypes: ["core"] }, "error"),
    forbid("business-no-framework", business, {
      path: "^node_modules/(next|react|react-dom|server-only|drizzle-orm|@libsql/client)/",
    }, "error"),
    forbid("shared-pure", "^src/shared/", { path: "^src/", pathNot: "^src/shared/" }, "error"),
    forbid("domain-pure", "^src/features/([^/]+)/domain/", {
      path: "^src/",
      pathNot: "^src/(shared/|features/$1/domain/)",
    }, "error"),
    forbid("application-ports-only", "^src/features/([^/]+)/application/", {
      path: "^src/",
      pathNot: "^src/(shared/|features/$1/(application|domain)/|features/[^/]+/index\\.ts$)",
    }, "error"),
    forbid("ui-no-infrastructure", "^src/(components/|features/[^/]+/ui/)", {
      path: "^src/(features/[^/]+/infrastructure/|platform/)",
    }, "error"),
    // WP4 slice 4c (recorded in the CR): feature UI may compose another feature's
    // ui/ leaf components and call its server-action modules (the client-safe
    // "use server" seam). Everything else cross-feature stays barrel-only, and
    // the domain/application purity rules below still block those layers.
    forbid("feature-isolation", "^src/features/([^/]+)/", {
      path: "^src/features/",
      pathNot: "^src/features/($1/|[^/]+/index\\.ts$|[^/]+/ui/|[^/]+/server/[^/]*actions[^/]*\\.ts$)",
    }, "error"),
    // WP6 slice 6r/6s: src/ai tool adapters are server composition code, so
    // they may consume feature `server/*actions*.ts` seams exactly like
    // feature-to-feature server calls; client-safe surfaces stay barrel-only.
    forbid("ai-public-use-cases", "^src/ai/", {
      path: "^src/features/",
      pathNot: "^src/features/[^/]+/(index\\.ts$|server/[^/]*actions[^/]*\\.ts$)",
    }, "error"),
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsConfig: { fileName: "tsconfig.json" },
    tsPreCompilationDeps: "specify",
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default"],
    },
  },
};
