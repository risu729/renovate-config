// This Node-only integration test uses Renovate's native modules and a temporary checkout.
/* oxlint-disable import/no-nodejs-modules, node/no-sync */
// Renovate caches lookups in shared state, so look up dependencies sequentially.
/* oxlint-disable eslint/no-await-in-loop */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import test, { after } from "node:test";
import { pathToFileURL, URL } from "node:url";

// oxlint-disable-next-line import/no-relative-parent-imports
import preset from "../default.json" with { type: "json" };
import renovateEntry from "./renovate-entry.mts";

// Use the mise-pinned installation, like test/mise.integration.mts.
const executable =
  process.env["RENOVATE_EXECUTABLE"] ??
  execFileSync("mise", ["which", "renovate"], { encoding: "utf8" }).trim();
const renovateUrl = pathToFileURL(renovateEntry(executable));
const loadRenovate = (modulePath: string) => import(new URL(modulePath, renovateUrl).href);
const { getConfig } = await loadRenovate("./config/defaults.js");
const { GlobalConfig } = await loadRenovate("./config/global.js");
const { mergeChildConfig } = await loadRenovate("./config/index.js");
const { resolveConfigPresets } = await loadRenovate("./config/presets/index.js");
const { init } = await loadRenovate("./logger/index.js");
const { extractPackageFile: extractRegex } = await loadRenovate(
  "./modules/manager/custom/regex/index.js",
);
const { extractPackageFile: extractJsonata } = await loadRenovate(
  "./modules/manager/custom/jsonata/index.js",
);
const { GithubReleasesDatasource } = await loadRenovate(
  "./modules/datasource/github-releases/index.js",
);
const { GithubTagsDatasource } = await loadRenovate("./modules/datasource/github-tags/index.js");
const { extractPackageFile: extractActions } = await loadRenovate(
  "./modules/manager/github-actions/extract.js",
);
const { applyPackageRules } = await loadRenovate("./util/package-rules/index.js");
const { getMatchingFiles } = await loadRenovate("./workers/repository/extract/file-match.js");
const { lookupUpdates } = await loadRenovate("./workers/repository/process/lookup/index.js");
const { doAutoReplace } = await loadRenovate("./workers/repository/update/branch/auto-replace.js");
const { branchifyUpgrades } = await loadRenovate("./workers/repository/updates/branchify.js");

interface Dependency {
  currentValue: string;
  datasource: string;
  depName: string;
  packageName: string;
}

interface Upgrade {
  newValue: string;
  packageFile: string;
}

await init();
// Renovate's doAutoReplace writes each replacement to the local directory before it re-extracts the file.
const localDir = mkdtempSync(path.join(tmpdir(), "repo-checks-"));
after(() => rmSync(localDir, { force: true, recursive: true }));
GlobalConfig.set({ dryRun: "full", localDir, platform: "github" });
const resolved = await resolveConfigPresets(preset);
const config = mergeChildConfig(getConfig(), resolved.config);
Object.assign(config, {
  errors: [],
  repoIsOnboarded: true,
  semanticCommits: "disabled",
  warnings: [],
});

const managerFor = (manager: "regex" | "jsonata") => {
  const entry = preset.customManagers.find(
    ({ depNameTemplate, customType }) =>
      depNameTemplate === "repo-checks" && customType === manager,
  );
  assert.ok(entry);
  return { ...entry, manager };
};

const managers = {
  "hk.pkl": managerFor("regex"),
  "tombi.toml": managerFor("jsonata"),
};

// Releases of risu729/repo-checks. Own releases skip the cooldown, but use old ones anyway.
// No request reaches GitHub: the datasource returns these releases for every repository.
const releaseTimestamp = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
const requested: string[] = [];
const getReleases = ({ packageName }: { packageName: string }) => {
  requested.push(packageName);
  return Promise.resolve({
    releases: ["v4.4.0", "v4.4.1", "v4.5.0", "v4.6.0"].map((version) => ({
      releaseTimestamp,
      version,
    })),
  });
};
GithubReleasesDatasource.prototype.getReleases = getReleases;
GithubTagsDatasource.prototype.getReleases = getReleases;

const workflow = ".github/workflows/mise-audit.yml";
const workflowContent = `jobs:
  audit:
    runs-on: ubuntu-26.04
    steps:
      - uses: risu729/repo-checks/.github/actions/mise-audit@v4.4.1
`;
const files = {
  "hk.pkl": `amends "https://raw.githubusercontent.com/risu729/repo-checks/v4.4.1/presets.pkl"
import "https://raw.githubusercontent.com/risu729/repo-checks/v4.4.1/helpers.pkl"
`,
  "tombi.toml": `#:schema tombi://www.schemastore.org/tombi.json
# extends = ["https://raw.githubusercontent.com/risu729/repo-checks/v1.0.0/tombi.toml"]
extends = [
  "https://raw.githubusercontent.com/other/repo-checks/v1.2.3/tombi.toml",
  "https://raw.githubusercontent.com/risu729/repo-checks/v4.4.1/tombi.toml",
]

[[schemas]]
path = "https://raw.githubusercontent.com/risu729/repo-checks/v2.0.0/tombi.toml"
include = ["pyproject.toml"]
`,
};

const extractFile = async (packageFile: keyof typeof managers) => {
  const extractPackageFile = packageFile === "hk.pkl" ? extractRegex : extractJsonata;
  const extracted: { deps: Dependency[] } | null = await extractPackageFile(
    files[packageFile],
    packageFile,
    managers[packageFile],
  );
  assert.ok(extracted, packageFile);
  return extracted;
};

test("the repo-checks managers scan hk.pkl and every tombi config file", () => {
  const candidates = [
    ".config/tombi.toml",
    ".tombi.toml",
    "Cargo.toml",
    "hk.pkl",
    "mise.toml",
    "packages/app/tombi.toml",
    "pyproject.toml",
    "tombi.toml",
  ];
  assert.deepEqual(getMatchingFiles(managers["hk.pkl"], candidates), ["hk.pkl"]);
  assert.deepEqual(getMatchingFiles(managers["tombi.toml"], candidates), [
    ".config/tombi.toml",
    ".tombi.toml",
    "packages/app/tombi.toml",
    "tombi.toml",
  ]);
});

test("tombi.toml yields the same repo-checks dependency as hk.pkl", async () => {
  const dependency = {
    currentValue: "4.4.1",
    datasource: "github-releases",
    depName: "repo-checks",
    packageName: "risu729/repo-checks",
  };
  const tombi = await extractFile("tombi.toml");
  const pkl = await extractFile("hk.pkl");
  assert.partialDeepStrictEqual(tombi.deps, [dependency]);
  assert.partialDeepStrictEqual(pkl.deps, [dependency, dependency]);
});

const lookupDeps = async (
  extracted: { deps: Dependency[] },
  manager: { manager: string },
  packageFile: string,
) => {
  const deps = [];
  for (const dependency of extracted.deps) {
    const dependencyConfig = await applyPackageRules(
      mergeChildConfig(config, { ...extracted, ...dependency, ...manager, packageFile }),
      "test",
    );
    assert.equal(dependencyConfig.groupName, "repo-checks");
    const lookup = await lookupUpdates(dependencyConfig);
    const { err, val } = lookup.unwrap();
    assert.ifError(err);
    deps.push({ ...dependency, updates: val.updates });
  }
  return { ...extracted, deps, packageFile };
};

const lookupFile = async (packageFile: keyof typeof managers) =>
  lookupDeps(await extractFile(packageFile), managers[packageFile], packageFile);

const lookupWorkflow = async () => {
  const extracted: { deps: Dependency[] } = await extractActions(workflowContent, workflow, config);
  // Renovate's fetch step fills in the package name from the dependency name.
  const deps = extracted.deps.filter(({ datasource }) => datasource === "github-tags");
  for (const dependency of deps) {
    dependency.packageName = dependency.depName;
  }
  assert.partialDeepStrictEqual(deps, [{ currentValue: "v4.4.1", depName: "risu729/repo-checks" }]);
  return lookupDeps({ ...extracted, deps }, { manager: "github-actions" }, workflow);
};

const makeBranch = async () => {
  const { branches } = await branchifyUpgrades(config, {
    "github-actions": [await lookupWorkflow()],
    jsonata: [await lookupFile("tombi.toml")],
    regex: [await lookupFile("hk.pkl")],
  });
  const repoChecksBranches = branches.filter(
    ({ branchName }: { branchName: string }) => branchName === "renovate/repo-checks",
  );
  assert.equal(repoChecksBranches.length, 1);
  const [branch] = repoChecksBranches;
  return branch;
};

test("one repo-checks branch updates the pins in hk.pkl, tombi.toml and the audit workflow", async () => {
  const branch = await makeBranch();
  assert.deepEqual([...new Set(requested)], ["risu729/repo-checks"]);
  assert.deepEqual(
    branch.upgrades
      .map(({ newValue, packageFile }: Upgrade) => `${packageFile} ${newValue}`)
      .toSorted(),
    [`${workflow} v4.6.0`, "hk.pkl 4.6.0", "hk.pkl 4.6.0", "tombi.toml 4.6.0"],
  );
});

test("the repo-checks branch rewrites the tagged URL in tombi.toml", async () => {
  const branch = await makeBranch();
  const upgrade = branch.upgrades.find(({ packageFile }: Upgrade) => packageFile === "tombi.toml");
  assert.equal(
    await doAutoReplace(upgrade, files["tombi.toml"], false),
    files["tombi.toml"].replace("/v4.4.1/", "/v4.6.0/"),
  );
});
