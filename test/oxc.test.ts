import { expect, test } from "bun:test";

// oxlint-disable-next-line import/no-relative-parent-imports
import config from "../default.json" with { type: "json" };

// A sample of the tags of oxc-project/oxc, which carries every oxc tool and crate.
const tags = [
  "v0.1.1",
  "crates_v0.130.0",
  "oxlint_v1.16.0",
  "apps_v1.28.0",
  "apps_v1.84.0",
  "oxlint_v1.84.0",
  "oxlint_v1.97.0",
  "oxfmt_v0.69.0",
  "oxfmt_v0.82.0",
  "oxc_parser@0.1.0",
];

const findRule = (packageName: string) =>
  config.packageRules.find((rule) => rule.matchPackageNames?.includes(packageName));

const extract = (packageName: string) => {
  const pattern = findRule(packageName)?.extractVersion;
  expect(pattern).toBeString();
  const extractVersion = new RegExp(String(pattern), "u");
  return tags.flatMap((tag) => extractVersion.exec(tag)?.groups?.["version"] ?? []);
};

test.each(["oxc-project/oxc/oxlint", "oxc-project/oxc/oxfmt"])(
  "%s extracts versions only for GitHub tags",
  (packageName) => {
    expect(findRule(packageName)).toEqual({
      extractVersion: expect.any(String),
      matchDatasources: ["github-tags"],
      matchPackageNames: [packageName],
    });
  },
);

test("oxlint versions come from its apps_v and oxlint_v tags", () => {
  expect(extract("oxc-project/oxc/oxlint")).toEqual([
    "1.16.0",
    "1.28.0",
    "1.84.0",
    "1.84.0",
    "1.97.0",
  ]);
});

test("oxfmt versions come from its oxfmt_v tags only", () => {
  // The apps_v tags carry the oxlint version, even for releases that included oxfmt.
  expect(extract("oxc-project/oxc/oxfmt")).toEqual(["0.69.0", "0.82.0"]);
});
