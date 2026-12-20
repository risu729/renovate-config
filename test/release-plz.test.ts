import { expect, test } from "bun:test";

// oxlint-disable-next-line import/no-relative-parent-imports
import config from "../default.json" with { type: "json" };

// A sample of the tags of release-plz/release-plz, which carries every crate of the workspace.
const tags = [
  "release-plz-v0.3.159",
  "release-plz-v0.5.0",
  "release_plz_core-v0.44.0",
  "cargo_utils-v0.1.71",
  "git_cmd-v0.6.30",
  "next_version-v0.2.27",
  "test_logs-v0.1.0",
];

const rule = config.packageRules.find((packageRule) =>
  packageRule.matchPackageNames?.includes("release-plz/release-plz"),
);

test("release-plz extracts versions for its GitHub releases and tags only", () => {
  expect(rule).toEqual({
    extractVersion: expect.any(String),
    matchDatasources: ["github-releases", "github-tags"],
    matchPackageNames: ["release-plz/release-plz"],
  });
});

test("release-plz versions come from its release-plz-v tags only", () => {
  const extractVersion = new RegExp(String(rule?.extractVersion), "u");
  expect(tags.flatMap((tag) => extractVersion.exec(tag)?.groups?.["version"] ?? [])).toEqual([
    "0.3.159",
    "0.5.0",
  ]);
});
