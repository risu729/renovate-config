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
const { lookupUpdates } = await loadRenovate("./workers/repository/process/lookup/index.js");
const { applyPackageRules } = await loadRenovate("./util/package-rules/index.js");

interface Dependency {
  currentValue: string;
  datasource: string;
  depName: string;
  extractVersion?: string;
  packageName: string;
}

await init();
// The directory has no mise.lock; each case passes the locked version mise records instead.
GlobalConfig.set({ dryRun: "full", localDir: fileURLToPath(new URL("./", import.meta.url)) });
const resolved = await resolveConfigPresets(preset);
const config = mergeChildConfig(getConfig(), resolved.config);

// Release tags per repository, all older than the release cooldown.
// No request reaches GitHub: the datasource returns these tags.
const releaseTimestamp = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
const tags: Record<string, string[]> = {
  "betterleaks/betterleaks": ["v2.0.0", "v2.0.1"],
  "example/prefixed": ["release-1.0.0", "release-1.1.0"],
  "example/spm": ["v2.3.0", "v2.4.0"],
  "example/ubi": ["v1.0.0", "v1.1.0"],
  "oven-sh/bun": ["bun-v1.4.4", "bun-v1.4.5"],
  "rvben/rumdl": ["v0.4.1", "v0.4.2"],
  "xd009642/tarpaulin": ["0.38.1", "0.38.2"],
};
GithubReleasesDatasource.prototype.getReleases = ({ packageName }: { packageName: string }) =>
  Promise.resolve({
    releases: (tags[packageName] ?? []).map((version) => ({ releaseTimestamp, version })),
  });

// Each tool with the version mise records in mise.lock and the value Renovate should write.
// Without the preset rule, betterleaks would get v2.0.1 and rumdl v0.4.2.
const cases: Record<string, { lockedVersion: string; newValue: string }> = {
  // A mise registry tool that Renovate looks up through its github backend.
  // Not jactionlint: since Renovate 45.47, replacements:jactionlint-to-arbitre also proposes arbitre.
  betterleaks: { lockedVersion: "2.0.0", newValue: "2.0.1" },
  // Tools with their own extractVersion keep it
  bun: { lockedVersion: "1.4.4", newValue: "1.4.5" },
  "github:example/prefixed": { lockedVersion: "1.0.0", newValue: "1.1.0" },
  // Tags without a v
  "github:xd009642/tarpaulin": { lockedVersion: "0.38.1", newValue: "0.38.2" },
  // Renovate's static entry; the aqua backend locks the version as written, and the v is dropped
  rumdl: { lockedVersion: "v0.4.1", newValue: "0.4.2" },
  // The spm backend checks out the tag as written
  "spm:example/spm": { lockedVersion: "v2.3.0", newValue: "v2.4.0" },
  // Ubi keeps the v of the current value
  "ubi:example/ubi": { lockedVersion: "v1.0.0", newValue: "v1.1.0" },
};

const extracted: { deps: Dependency[] } | null = await extractPackageFile(
  `[tools]
betterleaks = "2.0.0"
bun = "1.4.4"
"github:example/prefixed" = { version = "1.0.0", version_prefix = "release-" }
"github:xd009642/tarpaulin" = "0.38.1"
rumdl = "v0.4.1"
"spm:example/spm" = "v2.3.0"
"ubi:example/ubi" = "v1.0.0"
`,
  "mise.toml",
  {},
);
assert.ok(extracted);

test("mise looks up every case as GitHub releases", () => {
  assert.deepEqual(
    extracted.deps.map(({ datasource, depName }) => [depName, datasource]),
    Object.keys(cases).map((depName) => [depName, "github-releases"]),
  );
});

test("mise versions keep or drop the v as mise records them", async () => {
  for (const dependency of extracted.deps) {
    const expected = cases[dependency.depName];
    assert.ok(expected, dependency.depName);
    const dependencyConfig = await applyPackageRules(
      mergeChildConfig(config, {
        ...dependency,
        lockedVersion: expected.lockedVersion,
        manager: "mise",
        packageFile: "mise.toml",
      }),
      "test",
    );
    const lookup = await lookupUpdates(dependencyConfig);
    const { err, val } = lookup.unwrap();
    assert.ifError(err);
    assert.deepEqual(
      val.updates.map(({ newValue }: { newValue: string }) => newValue),
      [expected.newValue],
      dependency.depName,
    );
  }
});
