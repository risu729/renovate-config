import { expect, test } from "bun:test";

// oxlint-disable-next-line import/no-relative-parent-imports
import config from "../default.json" with { type: "json" };

const rule = config.packageRules.find((packageRule) =>
  packageRule.matchJsonata?.some((expression) => expression.includes("extractVersion")),
);

test("mise GitHub release lookups without an extractVersion strip the v", () => {
  expect(rule).toEqual({
    extractVersion: expect.any(String),
    matchDatasources: ["github-releases"],
    matchDepNames: ["/^(?:github:)?[^:]+$/"],
    matchJsonata: [expect.any(String)],
    matchManagers: ["mise"],
  });
});

test("the v is optional in the tag", () => {
  const extractVersion = new RegExp(String(rule?.extractVersion), "u");
  expect(["v2.7.2", "0.38.1"].map((tag) => extractVersion.exec(tag)?.groups?.["version"])).toEqual([
    "2.7.2",
    "0.38.1",
  ]);
});
