import { readFileSync } from "node:fs";
import { cruise } from "dependency-cruiser";
import extractTsConfig from "dependency-cruiser/config-utl/extract-ts-config";
import ruleSet from "../../.dependency-cruiser.cjs";

const tsConfig = extractTsConfig(ruleSet.options.tsConfig.fileName);
const { output: { summary } } = await cruise(["src"], { ruleSet, validate: true }, {}, { tsConfig });

// No churn budget: deleting one violation cannot buy a new one. Store the entire path for cycles.
const baseline = JSON.parse(readFileSync(new URL("legacy-edges.json", import.meta.url), "utf8"));
const remaining = new Set();
for (const [rule, sources] of Object.entries(baseline)) {
  for (const [source, targets] of Object.entries(sources)) {
    for (const target of targets) remaining.add(`${rule}: ${source} -> ${target}`);
  }
}

const errors = [];
for (const { rule, from, to, cycle } of summary.violations) {
  const target = cycle ? cycle.map(({ name }) => name).join(" -> ") : to;
  const edge = `${rule.name}: ${from} -> ${target}`;
  if (!remaining.delete(edge) || rule.severity !== "warn") errors.push(edge);
}
for (const stale of remaining) errors.push(`Remove resolved legacy edge: ${stale}`);
for (const error of errors) console.error(error);
console.log(`dependency-cruiser: ${summary.totalCruised} modules, ${summary.totalDependenciesCruised} dependencies, ` +
  `${summary.warn} warnings, ${errors.length} errors`);
if (errors.length) process.exitCode = 1;
