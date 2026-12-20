// GitHub Actions are locked by `.github/workflows/actions.lock`, not by digests in `uses:`.
/* oxlint-disable import/no-nodejs-modules, node/no-sync */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import process from "node:process";
import test from "node:test";
import { pathToFileURL, URL } from "node:url";

// oxlint-disable-next-line import/no-relative-parent-imports
import preset from "../default.json" with { type: "json" };
import renovateEntry from "./renovate-entry.mts";

type Config = Record<string, unknown>;

const executable =
  process.env["RENOVATE_EXECUTABLE"] ??
  execFileSync("mise", ["which", "renovate"], { encoding: "utf8" }).trim();
const renovateUrl = pathToFileURL(renovateEntry(executable));
const loadRenovate = (path: string) => import(new URL(path, renovateUrl).href);
const { getConfig } = await loadRenovate("./config/defaults.js");
const { mergeChildConfig } = await loadRenovate("./config/index.js");
const { resolveConfigPresets } = await loadRenovate("./config/presets/index.js");
const { init } = await loadRenovate("./logger/index.js");

await init();
const resolved = await resolveConfigPresets(preset);
const effective: Config = mergeChildConfig(getConfig(), resolved.config);
const rules = (effective["packageRules"] ?? []) as Config[];

const matchesActions = (rule: Config): boolean => {
  const depTypes = rule["matchDepTypes"];
  return Array.isArray(depTypes) && (depTypes.includes("action") || depTypes.includes("workflow"));
};

test("GitHub Actions are not pinned to digests", () => {
  assert.notEqual(effective["pinDigests"], true);
  const pinning = rules.filter((rule) => rule["pinDigests"] === true && matchesActions(rule));
  assert.deepEqual(pinning, []);
});

test("Docker images are still pinned to digests", () => {
  const docker = rules.filter(
    (rule) =>
      rule["pinDigests"] === true &&
      Array.isArray(rule["matchDatasources"]) &&
      rule["matchDatasources"].includes("docker"),
  );
  assert.notDeepEqual(docker, []);
});
