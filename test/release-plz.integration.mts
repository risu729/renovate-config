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
const { GithubReleasesDatasource } = await loadRenovate(
  "./modules/datasource/github-releases/index.js",
);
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

// A sample of the tags of release-plz/release-plz, all older than the release cooldown.
// No request reaches GitHub: both datasources return these tags for every repository.
const releaseTimestamp = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
const tags = [
  "release-plz-v0.3.158",
  "release-plz-v0.3.159",
  "release-plz-v0.4.3",
  "release-plz-v0.5.0",
  "release_plz_core-v0.44.0",
  "cargo_utils-v0.1.71",
  "git_cmd-v0.6.30",
];
const requested: string[] = [];
const getReleases = ({ packageName }: { packageName: string }) => {
  requested.push(packageName);
  return Promise.resolve({ releases: tags.map((version) => ({ releaseTimestamp, version })) });
};
GithubReleasesDatasource.prototype.getReleases = getReleases;
GithubTagsDatasource.prototype.getReleases = getReleases;

const extracted: { deps: Dependency[] } | null = await extractPackageFile(
  `[tools]
release-plz = "0.3.159"
"aqua:release-plz/release-plz" = "0.3.159"
"github:release-plz/release-plz" = "0.3.159"
`,
  "mise.toml",
  {},
);
assert.ok(extracted);

test("mise resolves release-plz to the release-plz monorepo", () => {
  // Renovate prefers the github backend from its copy of the mise registry.
  assert.partialDeepStrictEqual(extracted.deps, [
    {
      datasource: "github-releases",
      depName: "release-plz",
      packageName: "release-plz/release-plz",
    },
    { datasource: "github-tags", packageName: "release-plz/release-plz" },
    { datasource: "github-releases", packageName: "release-plz/release-plz" },
  ]);
});

test("release-plz updates to the latest release-plz tag", async () => {
  for (const dependency of extracted.deps) {
    const dependencyConfig = await applyPackageRules(
      mergeChildConfig(config, { ...dependency, manager: "mise", packageFile: "mise.toml" }),
      "test",
    );
    const lookup = await lookupUpdates(dependencyConfig);
    const { err, val } = lookup.unwrap();
    assert.ifError(err);
    assert.deepEqual(
      val.updates.map(({ newValue }: { newValue: string }) => newValue),
      ["0.5.0"],
      dependency.depName,
    );
  }
  assert.ok(requested.length > 0);
});
