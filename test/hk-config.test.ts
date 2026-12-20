import { expect, test } from "bun:test";

// oxlint-disable-next-line import/no-relative-parent-imports
import config from "../default.json" with { type: "json" };
import defined from "./defined.ts";

const manager = defined(
  config.customManagers.find(({ depNameTemplate }) => depNameTemplate === "hk-config"),
  "hk-config custom manager",
);

// Renovate reads a pattern wrapped in slashes as a regular expression.
const filePatterns = manager.managerFilePatterns.map(
  (pattern) => new RegExp(pattern.slice(1, -1), "u"),
);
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
])("%s is scanned for hk-config pins", (path) => {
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
])("%s is not scanned for hk-config pins", (path) => {
  expect(matchesFile(path)).toBeFalse();
});

test("one dependency name covers hk.pkl and tombi.toml, so their pins share a branch", () => {
  expect(manager).toMatchObject({
    datasourceTemplate: "github-releases",
    depNameTemplate: "hk-config",
    packageNameTemplate: "risu729/hk-config",
  });
  expect(
    config.packageRules.find(({ matchDepNames }) => matchDepNames?.includes("hk-config")),
  ).toEqual({ groupName: "hk-config", matchDepNames: ["hk-config"] });
});

test("tombi.toml extends the shared configuration by its tagged URL", () => {
  const content = `extends = ["https://raw.githubusercontent.com/risu729/hk-config/v4.4.1/tombi.toml"]

[[schemas]]
path = "https://json.schemastore.org/pyproject.json"
include = ["pyproject.toml"]
`;
  expect(extract(content)).toEqual(["4.4.1"]);
});

test("hk.pkl amends and imports hk-config by its tagged URL", () => {
  const content = `amends "https://raw.githubusercontent.com/risu729/hk-config/v4.4.1/presets.pkl"
import "https://raw.githubusercontent.com/risu729/hk-config/v4.4.1/helpers.pkl"
`;
  expect(extract(content)).toEqual(["4.4.1", "4.4.1"]);
});
