// This Node-only integration test uses Renovate's native modules.
/* oxlint-disable import/no-nodejs-modules, node/no-sync */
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
const { CondaDatasource } = await loadRenovate("./modules/datasource/conda/index.js");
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

// No request reaches Anaconda.org: the stub records each requested URL.
// It answers only at conda-forge/tippecanoe, where the Anaconda.org API serves the package.
const releaseTimestamp = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
const requested: string[] = [];
CondaDatasource.prototype.getReleases = ({
  packageName,
  registryUrl,
}: {
  packageName: string;
  registryUrl: string;
}) => {
  // Renovate trims the trailing slash of a registry URL and joins the package name to it.
  const url = `${registryUrl.replace(/\/$/u, "")}/${packageName}`;
  requested.push(url);
  if (url !== "https://api.anaconda.org/package/conda-forge/tippecanoe") {
    // oxlint-disable-next-line unicorn/no-null -- Renovate's datasources return null for no package
    return Promise.resolve(null);
  }
  return Promise.resolve({
    releases: ["2.78.0", "2.79.0", "2.80.0"].map((version) => ({ releaseTimestamp, version })),
  });
};

const extracted: { deps: Dependency[] } | null = await extractPackageFile(
  `[tools]
"conda:tippecanoe" = "2.79.0"
`,
  "mise.toml",
  {},
);
assert.ok(extracted);
const [dependency] = extracted.deps;
assert.ok(dependency);

test("mise passes the bare conda package name to the conda datasource", () => {
  assert.partialDeepStrictEqual(dependency, {
    datasource: "conda",
    depName: "conda:tippecanoe",
    packageName: "tippecanoe",
  });
});

test("a mise conda tool updates from its conda-forge package", async () => {
  const dependencyConfig = await applyPackageRules(
    mergeChildConfig(config, { ...dependency, manager: "mise", packageFile: "mise.toml" }),
    "test",
  );
  const lookup = await lookupUpdates(dependencyConfig);
  const { err, val } = lookup.unwrap();
  assert.ifError(err);
  assert.deepEqual(
    val.updates.map(({ newValue }: { newValue: string }) => newValue),
    ["2.80.0"],
  );
  assert.deepEqual(requested, ["https://api.anaconda.org/package/conda-forge/tippecanoe"]);
});
