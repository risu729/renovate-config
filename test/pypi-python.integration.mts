// This Node-only integration test loads Renovate's native modules.
// Package rules read shared config, so check dependencies sequentially.
/* oxlint-disable eslint/no-await-in-loop */
/* oxlint-disable import/no-nodejs-modules, node/no-sync */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import process from "node:process";
import test from "node:test";
import { pathToFileURL, URL } from "node:url";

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
const { mergeChildConfig } = await loadRenovate("./config/index.js");
const { resolveConfigPresets } = await loadRenovate("./config/presets/index.js");
const { init, logger } = await loadRenovate("./logger/index.js");
const { extractPackageFile } = await loadRenovate("./modules/manager/custom/jsonata/index.js");
const { get: getVersioning } = await loadRenovate("./modules/versioning/index.js");
const { applyPackageRules } = await loadRenovate("./util/package-rules/index.js");

await init();
const resolved = await resolveConfigPresets(preset);
const config = mergeChildConfig(getConfig(), resolved.config);
const manager = preset.customManagers.find(
  (customManager) =>
    customManager.description ===
    "Updates the python option of pypi and pipx tools in mise config files",
);
assert.ok(manager);

const extracted: { deps: { currentValue: string; depName: string }[] } | null =
  await extractPackageFile(
    `[tools]
python = "3.14"
yamllint = { version = "1.38.0", python = "3.14" }
"pipx:black" = [{ version = "25.1.0", python = "3.13" }]
`,
    "mise.toml",
    manager,
  );
assert.ok(extracted);

test("each tool's python option is a separate CPython dependency", () => {
  assert.partialDeepStrictEqual(extracted.deps, [
    {
      currentValue: "3.14",
      datasource: "github-tags",
      depName: "yamllint python",
      packageName: "python/cpython",
    },
    { currentValue: "3.13", depName: "pipx:black python", packageName: "python/cpython" },
  ]);
});

test("a new CPython minor updates the pin to that minor", async () => {
  for (const dependency of extracted.deps) {
    const matched = await applyPackageRules(mergeChildConfig(config, dependency), "test");
    assert.equal(matched.versioning, "python");
    assert.ok(!("groupName" in matched) || !matched.groupName);
    const versioning = getVersioning(matched.versioning);
    const extractVersion = new RegExp(matched.extractVersion, "u");
    const newVersion = extractVersion.exec("v3.15.0")?.groups?.["version"];
    assert.equal(newVersion, "3.15.0");
    assert.equal(
      versioning.getNewValue({
        currentValue: dependency.currentValue,
        currentVersion: `${dependency.currentValue}.0`,
        newVersion,
        rangeStrategy: matched.rangeStrategy,
      }),
      "3.15",
    );
  }
});

test("a mise config without [tools] gives no dependency and no warning", async () => {
  // Renovate bundles its own jsonata, which differs from the one the Bun tests use.
  const warnings: unknown[] = [];
  const { warn } = logger;
  logger.warn = (...args: unknown[]) => {
    warnings.push(args);
  };
  try {
    for (const content of ["", '[env]\nFOO = "bar"\n', '[tasks.test]\nrun = "true"\n']) {
      // oxlint-disable-next-line unicorn/no-null -- Renovate returns null for a file without dependencies
      assert.equal(await extractPackageFile(content, "mise.toml", manager), null, content);
    }
  } finally {
    logger.warn = warn;
  }
  assert.deepEqual(warnings, []);
});
