import { expect, test } from "bun:test";

import { Glob } from "bun";

// oxlint-disable-next-line import/no-relative-parent-imports
import config from "../default.json" with { type: "json" };

const exceptions = config.packageRules.filter((rule) => rule.minimumReleaseAge === "0 days");

test("release cooldown exceptions are limited to owned GitHub and npm packages", () => {
  expect(config.minimumReleaseAge).toBe("1 day");
  expect(config.minimumReleaseAgeBehaviour).toBe("timestamp-optional");
  expect(exceptions).toHaveLength(2);
  expect(exceptions).toEqual([
    expect.objectContaining({
      matchDatasources: ["github-releases", "github-tags"],
      matchPackageNames: ["risu729/**"],
    }),
    expect.objectContaining({
      matchDatasources: ["npm"],
      matchPackageNames: ["@risu729/**"],
    }),
  ]);
  for (const rule of exceptions) {
    // Custom managers can use short dependency names, such as repo-checks.
    expect(rule).not.toHaveProperty("matchDepNames");
    expect(rule).not.toHaveProperty("matchManagers");
    expect(rule).not.toHaveProperty("matchUpdateTypes");
  }
});

test.each([
  ["github-releases", "risu729/repo-checks", true],
  ["github-releases", "risu729/renovate-config", true],
  ["github-tags", "risu729/wrangler-deploy-action", true],
  ["npm", "@risu729/tsconfigs", true],
  ["npm", "@risu729/renovate-config", true],
  ["github-releases", "jdx/hk", false],
  ["github-releases", "jdx/mise", false],
  ["github-tags", "actions/checkout", false],
  ["github-releases", "risu729-other/repo-checks", false],
  ["github-tags", "other/risu729", false],
  ["github-releases", "@risu729/tsconfigs", false],
  ["npm", "@risu729-other/tsconfigs", false],
  ["npm", "risu729-package", false],
  ["npm", "risu729/repo-checks", false],
  ["docker", "risu729/image", false],
  ["gitlab-tags", "risu729/repo-checks", false],
] as const)("release cooldown exception for %s %s: %s", (datasource, packageName, exempt) => {
  const matches = exceptions.some(
    (rule) =>
      rule.matchDatasources?.includes(datasource) &&
      rule.matchPackageNames?.some((pattern) => new Glob(pattern).match(packageName)),
  );
  expect(matches).toBe(exempt);
});

test("dependencies keep Renovate's default filtering, PR creation and platform automerge", () => {
  // Renovate's defaults are internalChecksFilter strict, prCreation immediate and platformAutomerge true.
  // Strict filtering only raises matured releases, so GitHub-native automerge keeps the cooldown.
  // The integration tests check the resolved values.
  for (const key of ["internalChecksFilter", "platformAutomerge", "prCreation"]) {
    expect(config).not.toHaveProperty(key);
    for (const rule of config.packageRules) {
      expect(rule).not.toHaveProperty(key);
    }
  }
});
