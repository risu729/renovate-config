import { expect, test } from "bun:test";

// oxlint-disable-next-line import/no-relative-parent-imports
import config from "../default.json" with { type: "json" };
import defined from "./defined.ts";

const managers = config.customManagers.filter(
  ({ depNameTemplate }) => depNameTemplate === "repo-checks",
);
const manager = defined(
  managers.find(({ customType }) => customType === "regex"),
  "repo-checks custom manager",
);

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

test.each([
  "hk.pkl",
  "packages/app/hk.pkl",
  "tombi.toml",
  ".tombi.toml",
  ".config/tombi.toml",
  "packages/app/tombi.toml",
])("%s is scanned for repo-checks pins", (path) => {
  expect(matchesFile(path)).toBeTrue();
});

test.each([
  "pyproject.toml",
  "mytombi.toml",
  "tombi.toml.bak",
  "..tombi.toml",
  "tombi.json",
  "Cargo.toml",
  "mise.toml",
])("%s is not scanned for repo-checks pins", (path) => {
  expect(matchesFile(path)).toBeFalse();
});

test("one dependency name covers hk.pkl and tombi.toml, so their pins share a branch", () => {
  expect(managers).toHaveLength(2);
  for (const entry of managers) {
    expect(entry).toMatchObject({
      datasourceTemplate: "github-releases",
      depNameTemplate: "repo-checks",
      packageNameTemplate: "risu729/repo-checks",
    });
  }
  expect(config.packageRules.find(({ groupName }) => groupName === "repo-checks")).toEqual({
    groupName: "repo-checks",
    matchPackageNames: ["risu729/repo-checks"],
  });
});

test("hk.pkl amends and imports repo-checks by its tagged URL", () => {
  const content = `amends "https://raw.githubusercontent.com/risu729/repo-checks/v4.4.1/presets.pkl"
import "https://raw.githubusercontent.com/risu729/repo-checks/v4.4.1/helpers.pkl"
`;
  expect(extract(content)).toEqual(["4.4.1", "4.4.1"]);
});
