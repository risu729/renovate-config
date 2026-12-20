import { expect, test } from "bun:test";

import jsonata from "jsonata";

// oxlint-disable-next-line import/no-relative-parent-imports
import config from "../default.json" with { type: "json" };
import defined from "./defined.ts";
import response from "./fixtures/npm-registry-miniflare.json" with { type: "json" };

test("wrangler-compatibility-date JSONata expression", async () => {
  const expression = defined(
    config.customDatasources["wrangler-compatibility-date"].transformTemplates.at(0),
    "transformTemplates",
  );

  const result = await jsonata(expression).evaluate(response);
  expect(result).toMatchSnapshot();
});
