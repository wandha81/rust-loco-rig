/**
 * Idempotent SKILL.md storage backfill (`npm run skills:backfill`).
 *
 * Moves existing database-backed playbook bodies into managed files under the configured
 * skills root (`SKILLS_ROOT`, default `<cwd>/data/skills`) and stores a relative path
 * reference on each row, clearing the database copy only after the file is on disk. Rows
 * that cannot be migrated safely are left untouched and reported. Read-only validation of
 * repository bundles stays with `npm run skills:sync -- --check`.
 */
async function main() {
  const { backfillSkillFileStorage } = await import("@/features/delivery/infrastructure/skills/backfill");
  const { client } = await import("@/platform/db/client");
  try {
    console.log(JSON.stringify(await backfillSkillFileStorage()));
  } finally {
    await client.close();
  }
}

try {
  await main();
} catch (error) {
  console.error(`Skill storage backfill failed: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exitCode = 1;
}
