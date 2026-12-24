// This Node-only integration test uses Renovate's native modules and synchronous fixture setup.
/* oxlint-disable import/no-nodejs-modules, node/no-sync */
// Renovate shares repository caches, so exercise dependencies sequentially.
/* oxlint-disable eslint/no-await-in-loop */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import process from "node:process";
import test from "node:test";
import { fileURLToPath, pathToFileURL, URL } from "node:url";

// oxlint-disable-next-line import/no-relative-parent-imports
import preset from "../default.json" with { type: "json" };
import renovateEntry from "./renovate-entry.mts";

interface ExtractedDependency {
  currentDigest?: string;
  currentValue?: string;
  datasource: string;
  depName: string;
  depType?: string;
  packageName?: string;
}

interface Dependency extends ExtractedDependency {
  manager: string;
  packageFile: string;
  packageName: string;
}

// Use the mise-pinned installation, without adding a second Renovate dependency.
// The override also allows testing against the version running on hosted Renovate.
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
const { extractPackageFile: extractActions } = await loadRenovate(
  "./modules/manager/github-actions/extract.js",
);
const { extractPackageFile: extractDocker } = await loadRenovate(
  "./modules/manager/dockerfile/extract.js",
);
const { api: semver } = await loadRenovate("./modules/versioning/semver/index.js");
const { applyPackageRules } = await loadRenovate("./util/package-rules/index.js");
const { filterInternalChecks } = await loadRenovate(
  "./workers/repository/process/lookup/filter-checks.js",
);
const { applyMinimumReleaseAgeToDigestUpdate } = await loadRenovate(
  "./workers/repository/process/lookup/digest.js",
);
const { branchifyUpgrades } = await loadRenovate("./workers/repository/updates/branchify.js");
const { computeInternalChecksStatus } = await loadRenovate(
  "./workers/repository/update/branch/status-checks.js",
);

await init();
const fixtureUrl = new URL("fixtures/mise/", import.meta.url);
GlobalConfig.set({ dryRun: "full", localDir: fileURLToPath(fixtureUrl), platform: "github" });
const resolved = await resolveConfigPresets(preset);
const config = mergeChildConfig(getConfig(), resolved.config);
Object.assign(config, {
  errors: [],
  repoIsOnboarded: true,
  semanticCommits: "disabled",
  warnings: [],
});
assert.ok(
  !preset.customManagers.some(
    (manager) => manager.description === "Updates mise versions in GitHub Actions",
  ),
);

const dependencies: Dependency[] = [];
for (const [fixture, packageFile] of [
  ["workflow.yml", ".github/workflows/ci.yml"],
  ["action.yml", "action.yml"],
] as const) {
  const content = readFileSync(new URL(fixture, fixtureUrl), "utf8");
  const native: { deps: ExtractedDependency[] } | null = await extractActions(
    content,
    packageFile,
    {},
  );
  assert.ok(native);
  for (const dependency of native.deps) {
    dependencies.push({
      ...dependency,
      manager: "github-actions",
      packageFile,
      packageName: dependency.packageName ?? dependency.depName,
    });
  }
}
const docker: { deps: ExtractedDependency[] } | null = extractDocker(
  readFileSync(new URL("Dockerfile", fixtureUrl), "utf8"),
  "Dockerfile",
  {},
);
assert.ok(docker);
for (const dependency of docker.deps) {
  dependencies.push({
    ...dependency,
    manager: "dockerfile",
    packageFile: "Dockerfile",
    packageName: dependency.packageName ?? dependency.depName,
  });
}
const miseDependencies = dependencies.filter((dependency) =>
  ["jdx/mise", "jdxcode/mise"].includes(dependency.packageName),
);
assert.equal(miseDependencies.length, 3);

for (const packageFile of [".github/workflows/ci.yml", "action.yml"]) {
  test(`native extraction and grouping: ${packageFile}`, async () => {
    const extracted = miseDependencies.filter(
      (candidate) =>
        candidate.manager === "github-actions" && candidate.packageFile === packageFile,
    );
    assert.equal(extracted.length, 1);
    const [dependency] = extracted;
    assert.ok(dependency);
    assert.partialDeepStrictEqual(dependency, {
      currentDigest: "a".repeat(64),
      currentValue: "2026.11.0",
      datasource: "github-release-attachments",
      depType: "uses-with",
    });
    const matched = await applyPackageRules(mergeChildConfig(config, dependency), "test");
    assert.partialDeepStrictEqual(matched, {
      currentDigest: "a".repeat(64),
      datasource: dependency.datasource,
      groupName: "mise",
      internalChecksFilter: "strict",
      minimumReleaseAge: "1 day",
    });
    const major = await applyPackageRules(
      mergeChildConfig(config, { ...dependency, updateType: "major" }),
      "test",
    );
    assert.equal(major.automerge, true);
  });
}

test("mise-action stays outside native pin automerge", async () => {
  const actions = dependencies.filter((dependency) => dependency.packageName === "jdx/mise-action");
  assert.equal(actions.length, 2);
  for (const dependency of actions) {
    const matched = await applyPackageRules(
      mergeChildConfig(config, { ...dependency, updateType: "major" }),
      "test",
    );
    assert.notEqual(matched.groupName, "mise");
    assert.equal(matched.internalChecksFilter, "strict");
    assert.notEqual(matched.automerge, true);
  }
});

test("Docker stays outside native pin automerge", async () => {
  const dockerDependency = miseDependencies.find(
    (dependency) => dependency.manager === "dockerfile",
  );
  assert.ok(dockerDependency);
  const matchedDocker = await applyPackageRules(
    mergeChildConfig(config, { ...dockerDependency, updateType: "major" }),
    "test",
  );
  assert.notEqual(matchedDocker.automerge, true);
});

interface ReleaseFixture {
  ageHours: number;
  version: string;
}

// Docker Hub tags carry tag_last_pushed timestamps, so the Docker image
// (jdxcode/mise) ages like every other mise dependency.
const selectRelease = async (dependency: Dependency, releases: ReleaseFixture[]) => {
  const dependencyConfig = await applyPackageRules(
    mergeChildConfig(config, { ...dependency, currentVersion: "2026.11.0" }),
    "test",
  );
  return filterInternalChecks(
    dependencyConfig,
    semver,
    "test",
    releases.map(({ ageHours, version }) => ({
      releaseTimestamp: new Date(Date.now() - ageHours * 60 * 60 * 1000).toISOString(),
      version,
    })),
  );
};

const selectUpdate = async (dependency: Dependency, releases: ReleaseFixture[]) => {
  const selected = await selectRelease(dependency, releases);
  assert.ok(selected.release);
  return {
    ...selected.release,
    newValue: selected.release.version,
    newVersion: selected.release.version,
    pendingChecks: selected.pendingChecks,
    updateType: "patch",
    ...(dependency.currentDigest
      ? { newDigest: `${dependency.datasource === "docker" ? "sha256:" : ""}${"b".repeat(64)}` }
      : {}),
  };
};

const makeBranch = async (releases: ReleaseFixture[]) => {
  const packageFiles: Record<string, { deps: unknown[]; packageFile: string }[]> = {};
  for (const dependency of miseDependencies) {
    packageFiles[dependency.manager] = [
      ...(packageFiles[dependency.manager] ?? []),
      {
        deps: [{ ...dependency, updates: [await selectUpdate(dependency, releases)] }],
        packageFile: dependency.packageFile,
      },
    ];
  }
  const { branches } = await branchifyUpgrades(config, packageFiles);
  assert.equal(branches.length, 1);
  const [branch] = branches;
  assert.partialDeepStrictEqual(branch, {
    branchName: "renovate/mise",
    prCreation: "immediate",
  });
  assert.partialDeepStrictEqual(await computeInternalChecksStatus(branch), {
    stabilityStatus: "green",
  });
  return branch;
};

test("a young release stays pending for every mise dependency, including the Docker image", async () => {
  for (const dependency of miseDependencies) {
    const selected = await selectRelease(dependency, [{ ageHours: 1, version: "2026.11.1" }]);
    // Strict filtering keeps the only candidate but marks it pending, so no branch is created.
    assert.equal(selected.release?.version, "2026.11.1");
    assert.equal(selected.pendingChecks, true, `${dependency.manager}: ${dependency.packageFile}`);
  }
});

test("a mature release updates every mise dependency in the same branch", async () => {
  const branch = await makeBranch([{ ageHours: 48, version: "2026.11.1" }]);
  assert.equal(branch.upgrades.length, miseDependencies.length);
  for (const upgrade of branch.upgrades) {
    assert.equal(upgrade.newVersion, "2026.11.1");
    assert.equal(upgrade.pendingChecks, false);
  }
});

test("frequent releases select the same mature version for pins and the Docker image", async () => {
  // A release every six hours: only .1 has completed the one-day cooldown.
  const branch = await makeBranch(
    [25, 19, 13, 7, 1].map((ageHours, index) => ({
      ageHours,
      version: `2026.11.${index + 1}`,
    })),
  );
  assert.equal(branch.upgrades.length, miseDependencies.length);
  for (const upgrade of branch.upgrades) {
    assert.equal(upgrade.newVersion, "2026.11.1");
    assert.equal(upgrade.pendingChecks, false);
  }
});

// A rebuilt image changes the digest under an unchanged tag, so there is no new version to age.
for (const [outcome, ageHours, pending] of [
  ["stays pending for a day after the push", 1, true],
  ["is proposed a day after the push", 48, false],
] as const) {
  test(`a new digest of the same Docker tag ${outcome}`, async () => {
    const image = miseDependencies.find((dependency) => dependency.datasource === "docker");
    assert.ok(image);
    const dependencyConfig = await applyPackageRules(
      mergeChildConfig(config, { ...image, currentVersion: "2026.11.0" }),
      "test",
    );
    const update: { pendingChecks?: boolean; updateType: string } = { updateType: "digest" };
    await applyMinimumReleaseAgeToDigestUpdate(
      update,
      dependencyConfig,
      { updates: [update], warnings: [] },
      true,
      new Date(Date.now() - ageHours * 60 * 60 * 1000).toISOString(),
    );
    assert.equal(Boolean(update.pendingChecks), pending);
  });
}
