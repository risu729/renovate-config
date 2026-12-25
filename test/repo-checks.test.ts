import { expect, test } from "bun:test";

// oxlint-disable-next-line import/no-relative-parent-imports
import config from "../default.json" with { type: "json" };
import defined from "./defined.ts";

const managers = config.customManagers.filter(
  ({ depNameTemplate }) => depNameTemplate === "repo-checks",
);
const manager = defined(managers[0], "repo-checks custom manager");

// Renovate reads a pattern wrapped in slashes as a regular expression.
const filePatterns = managers
  .flatMap(({ managerFilePatterns }) => managerFilePatterns)
  .map((pattern) => new RegExp(pattern.slice(1, -1), "u"));
const matchesFile = (path: string) => filePatterns.some((pattern) => pattern.test(path));

const extract = (content: string) =>
  manager.matchStrings.flatMap((matchString) =>
    [...content.matchAll(new RegExp(matchString, "gu"))].map(
      (match) => match.groups?.["currentValue"],
    ),
  );

test.each(["hk.pkl", "packages/app/hk.pkl"])("%s is scanned for repo-checks pins", (path) => {
  expect(matchesFile(path)).toBeTrue();
});

test.each(["myhk.pkl", "hk.pkl.bak", "helpers.pkl", "mise.toml"])(
  "%s is not scanned for repo-checks pins",
  (path) => {
    expect(matchesFile(path)).toBeFalse();
  },
);

test("the hk.pkl manager and the audit action share a branch", () => {
  expect(managers).toHaveLength(1);
  expect(manager).toMatchObject({
    datasourceTemplate: "github-releases",
    packageNameTemplate: "risu729/repo-checks",
  });
  expect(config.packageRules.find(({ groupName }) => groupName === "repo-checks")).toEqual({
    groupName: "repo-checks",
    matchPackageNames: ["risu729/repo-checks"],
  });
});

test("hk.pkl amends and imports repo-checks from its package", () => {
  const content = `amends "package://github.com/risu729/repo-checks/releases/download/v12.0.0/repo-checks@12.0.0#/presets.pkl"
import "package://github.com/risu729/repo-checks/releases/download/v12.0.0/repo-checks@12.0.0#/helpers.pkl"
`;
  expect(extract(content)).toEqual(["12.0.0", "12.0.0"]);
});
