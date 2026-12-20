import { expect, test } from "bun:test";

// oxlint-disable-next-line import/no-relative-parent-imports
import config from "../default.json" with { type: "json" };

test("mise conda tools are looked up in the conda-forge channel", () => {
  const rules = config.packageRules.filter((rule) => rule.matchDatasources?.includes("conda"));
  expect(rules).toEqual([
    {
      matchDatasources: ["conda"],
      matchManagers: ["mise"],
      registryUrls: ["https://api.anaconda.org/package/conda-forge/"],
    },
  ]);
});
