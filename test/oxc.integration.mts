// This Node-only integration test uses Renovate's native modules.
/* oxlint-disable import/no-nodejs-modules, node/no-sync */
// Renovate caches lookups in shared state, so look up dependencies sequentially.
/* oxlint-disable eslint/no-await-in-loop */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import process from "node:process";
import test from "node:test";
import { fileURLToPath, pathToFileURL, URL } from "node:url";

// oxlint-disable-next-line import/no-relative-parent-imports
import preset from "../default.json" with { type: "json" };
import renovateEntry from "./renovate-entry.mts";

// Use the mise-pinned installation, like test/mise.integration.mts.
const executable =
  process.env["RENOVATE_EXECUTABLE"] ??
  execFileSync("mise", ["which", "renovate"], { encoding: "utf8" }).trim();
const renovateUrl = pathToFileURL(renovateEntry(executable));
const loadRenovate = (path: string) => import(new URL(path, renovateUrl).href);
const { getConfig } = await loadRenovate("./config/defaults.js");
const { GlobalConfig } = await loadRenovate("./config/global.js");
const { mergeChildConfig } = await loadRenovate("./config/index.js");
const { resolveConfigPresets } = await loadRenovate("./config/presets/index.js");
const { init } = await loadRenovate("./logger/index.js");
const { extractPackageFile } = await loadRenovate("./modules/manager/mise/extract.js");
const { GithubTagsDatasource } = await loadRenovate("./modules/datasource/github-tags/index.js");
const { lookupUpdates } = await loadRenovate("./workers/repository/process/lookup/index.js");
const { applyPackageRules } = await loadRenovate("./util/package-rules/index.js");

interface Dependency {
  currentValue: string;
  datasource: string;
  depName: string;
  packageName: string;
}

await init();
// The directory has no mise.lock, so extraction reads no locked versions.
GlobalConfig.set({ dryRun: "full", localDir: fileURLToPath(new URL("./", import.meta.url)) });
const resolved = await resolveConfigPresets(preset);
const config = mergeChildConfig(getConfig(), resolved.config);

// A sample of the tags of oxc-project/oxc, all older than the release cooldown.
// No request reaches GitHub: the datasource returns these tags for every repository.
const releaseTimestamp = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
const tags = [
  "v0.1.1",
  "crates_v0.130.0",
  "oxlint_v1.16.0",
  "apps_v1.73.0",
  "oxlint_v1.73.0",
  "apps_v1.84.0",
  "oxlint_v1.84.0",
  "oxlint_v1.97.0",
  "oxfmt_v0.75.0",
  "oxfmt_v0.82.0",
  "oxc_parser@0.1.0",
];
const requested: string[] = [];
GithubTagsDatasource.prototype.getReleases = ({ packageName }: { packageName: string }) => {
  requested.push(packageName);
  return Promise.resolve({ releases: tags.map((version) => ({ releaseTimestamp, version })) });
};

const extracted: { deps: Dependency[] } | null = await extractPackageFile(
  `[tools]
oxlint = "1.73.0"
oxfmt = "0.75.0"
"aqua:oxc-project/oxc/oxlint" = "1.73.0"
"aqua:oxc-project/oxc/oxfmt" = "0.75.0"
`,
  "mise.toml",
  {},
);
assert.ok(extracted);

const lookup = async (dependency: Dependency) => {
  const dependencyConfig = await applyPackageRules(
    mergeChildConfig(config, { ...dependency, manager: "mise", packageFile: "mise.toml" }),
    "test",
  );
  const result = await lookupUpdates(dependencyConfig);
  const { err, val } = result.unwrap();
  assert.ifError(err);
  return val.updates.map(({ newValue }: { newValue: string }) => newValue);
};

test("mise resolves the oxc tools to GitHub tags of the oxc monorepo", () => {
  // Renovate prefers the aqua backend from its copy of the mise registry.
  assert.partialDeepStrictEqual(extracted.deps, [
    { datasource: "github-tags", depName: "oxlint", packageName: "oxc-project/oxc/oxlint" },
    { datasource: "github-tags", depName: "oxfmt", packageName: "oxc-project/oxc/oxfmt" },
    { datasource: "github-tags", packageName: "oxc-project/oxc/oxlint" },
    { datasource: "github-tags", packageName: "oxc-project/oxc/oxfmt" },
  ]);
});

test("oxlint updates to the latest oxlint tag", async () => {
  for (const dependency of extracted.deps.filter(
    ({ packageName }) => packageName === "oxc-project/oxc/oxlint",
  )) {
    assert.deepEqual(await lookup(dependency), ["1.97.0"], dependency.depName);
  }
});

test("oxfmt updates to the latest oxfmt tag, not an oxlint version", async () => {
  for (const dependency of extracted.deps.filter(
    ({ packageName }) => packageName === "oxc-project/oxc/oxfmt",
  )) {
    assert.deepEqual(await lookup(dependency), ["0.82.0"], dependency.depName);
  }
  assert.ok(requested.length > 0);
});
