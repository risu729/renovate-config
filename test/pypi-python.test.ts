import { expect, test } from "bun:test";

import { Glob, TOML } from "bun";
import jsonata from "jsonata";

// oxlint-disable-next-line import/no-relative-parent-imports
import config from "../default.json" with { type: "json" };
import defined from "./defined.ts";

const manager = config.customManagers.find(
  (customManager) =>
    customManager.description ===
    "Updates the python option of pypi and pipx tools in mise config files",
);
const cpythonRule = config.packageRules.find((rule) =>
  rule.matchPackageNames?.includes("python/cpython"),
);

const extract = (toml: string): Promise<unknown> =>
  jsonata(defined(manager?.matchStrings[0], "pypi python manager")).evaluate(TOML.parse(toml));

test.each([
  ["mise.toml", true],
  ["mise.local.toml", true],
  [".mise.toml", true],
  ["mise/config.toml", true],
  [".config/mise/config.toml", true],
  [".config/mise/conf.d/python.toml", true],
  ["unix/home/.config/mise/config.toml", true],
  ["mise.lock", false],
  ["pyproject.toml", false],
] as const)("pypi python manager file matching: %s", (path, matches) => {
  expect(manager).toBeDefined();
  expect(
    defined(manager, "pypi python manager").managerFilePatterns.some((pattern) =>
      new Glob(pattern).match(path),
    ),
  ).toBe(matches);
});

test("pypi python manager gives each tool its own dependency", async () => {
  expect(
    await extract(`
[tools]
python = "3.14"
node = "26.13.1"
yamllint = { version = "1.38.0", python = "3.14" }
"pipx:black" = [{ version = "25.1.0", python = "3.13" }, "24.0.0"]
"pypi:ruff" = { version = "0.9.0" }
`),
  ).toEqual([
    { currentValue: "3.14", depName: "yamllint python" },
    { currentValue: "3.13", depName: "pipx:black python" },
  ]);
});

test.each([
  ["no tools", ""],
  ["no python option", '[tools]\nyamllint = "1.38.0"\n'],
  // Mise rejects a non-string python option, so there is nothing to update
  ["non-string python option", '[tools]\nyamllint = { version = "1.38.0", python = 3.14 }\n'],
] as const)("pypi python manager extracts nothing with %s", async (_name, toml) => {
  expect(await extract(toml)).toBeUndefined();
});

test("pypi python manager follows CPython minors with the CPython packageRule", () => {
  expect(manager).toMatchObject({
    datasourceTemplate: "github-tags",
    fileFormat: "toml",
    packageNameTemplate: "python/cpython",
  });
  // Each dependency carries its own depName, so no template may override it.
  expect(manager).not.toHaveProperty("depNameTemplate");
  expect(cpythonRule).toMatchObject({ matchDatasources: ["github-tags"], versioning: "python" });

  const extractVersion = new RegExp(
    defined(manager?.extractVersionTemplate, "extractVersionTemplate"),
    "u",
  );
  const version = (tag: string): string | undefined =>
    extractVersion.exec(tag)?.groups?.["version"];
  expect(version("v3.15.0")).toBe("3.15.0");
  expect(version("v3.15.2")).toBeUndefined();
  expect(version("v3.16.0a1")).toBeUndefined();
  expect(version("v3.15.0rc1")).toBeUndefined();
});
