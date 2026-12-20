import { expect, test } from "bun:test";

// oxlint-disable-next-line import/no-relative-parent-imports
import config from "../default.json" with { type: "json" };

const group = config.packageRules.find((rule) => rule.groupName === "mise");

test("mise version pins and the Docker Hub container share one stable group", () => {
  expect(group).toMatchObject({
    groupName: "mise",
    groupSingleUpdates: true,
    matchDatasources: ["github-releases", "github-release-attachments", "github-tags", "docker"],
    matchPackageNames: ["jdx/mise", "jdxcode/mise"],
    separateMajorMinor: false,
  });
  // Renovate's defaults already derive the branch name from groupName.
  // They also keep minor and patch updates together.
  expect(group).not.toHaveProperty("groupSlug");
  expect(group).not.toHaveProperty("separateMinorPatch");
  // Match package identities rather than dependency aliases.
  expect(group).not.toHaveProperty("matchDepNames");
  // Also group digest-only updates and initial digest pins.
  expect(group).not.toHaveProperty("matchUpdateTypes");
});

test.each([
  "jdx/mise-action",
  "jdx/hk",
  "ghcr.io/jdx/mise",
  "jdxcode/mise-action",
  "ghcr.io/other/mise",
])("mise grouping excludes unrelated packages: %s", (packageName) => {
  expect(group?.matchPackageNames).not.toContain(packageName);
});

test("mise grouping uses strict release filtering while retaining the release cooldown", () => {
  expect(config.minimumReleaseAge).toBe("1 day");
  expect(config.minimumReleaseAgeBehaviour).toBe("timestamp-optional");
  expect(group).not.toHaveProperty("minimumReleaseAge");
  // Runtime pins keep Renovate's default strict filtering like other releases.
  // The integration test checks the resolved value.
  for (const key of ["internalChecksFilter", "platformAutomerge", "prCreation"]) {
    expect(group).not.toHaveProperty(key);
    expect(config).not.toHaveProperty(key);
  }
});

test("mise grouping preserves datasource lookup and Docker digest pinning", () => {
  expect(group).not.toHaveProperty("overrideDatasource");
  expect(group).not.toHaveProperty("overridePackageName");
  expect(group).not.toHaveProperty("versioning");
  expect(group).not.toHaveProperty("pinDigests");
  expect(group).not.toHaveProperty("minimumGroupSize");
});
