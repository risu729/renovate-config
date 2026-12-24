# Risu's renovate-config

This is a
[Renovate Shareable Config Presets](https://docs.renovatebot.com/config-presets/)
to be used in my projects.

## Usage

Features:

- Extends Renovate best-practice defaults and pins versions.
- Does not pin GitHub Actions to commit digests
  (`helpers:pinGitHubActionDigests` from `config:best-practices` is ignored).
  Workflows reference exact release tags, such as `actions/checkout@v7.0.1`, and
  GitHub's workflow lockfile `.github/workflows/actions.lock` records the commit
  of each tag. Renovate regenerates that lockfile with `gh actions-lock` when it
  updates an action, but only for workflows the lockfile already lists, so run
  `gh actions-lock` yourself after adding a workflow. Existing digest pins are
  still updated until they are replaced with tags.
- Enables automerge for minor, patch, digest, and pin updates.
- Removes hourly and concurrent PR limits.
- Uses Renovate's default strict filtering (`internalChecksFilter: strict`) in
  its normal version-candidate selection to wait for the one-day release
  cooldown before creating update branches and PRs. An eligible mature candidate
  is preferred over a newer pending one; when every candidate in an update
  bucket is pending, no new branch or PR is created. Eligible updates still
  create PRs immediately (Renovate's default `prCreation: immediate`). This
  replaces Renovate's three-day wait for npm. Automerge uses GitHub's native
  auto-merge (Renovate's default `platformAutomerge: true`), so GitHub merges
  each PR once the repository's required checks pass, without waiting for the
  next Renovate run. Strict filtering keeps the cooldown, because only matured
  releases get a PR. Consumers should require their CI status check on the
  default branch, because GitHub auto-merge only waits for required checks. Own
  GitHub releases and tags (`risu729/**`) and npm packages (`@risu729/**`)
  remain exempt from the cooldown. Releases without timestamps remain eligible
  (`timestamp-optional`). Consumer `followTag` rules do not use the same
  mature-version fallback, so a frequently moving tag can still delay updates.
- Groups the Cloudflare toolchain (`cf`, `wrangler`, `miniflare`,
  `@cloudflare/vite-plugin`, and `@cloudflare/vitest-plugin`) in one
  `renovate/cloudflare` branch (major updates still get a separate
  `renovate/major-cloudflare` branch), because cf refuses to build with an older
  wrangler or Vite plugin and the Vitest plugin pins exact wrangler and
  miniflare versions.
- Keeps mise runtime pins and the official container in the same `renovate/mise`
  branch, with the same strict release filtering. The group matches the Docker
  Hub image `jdxcode/mise`, not `ghcr.io/jdx/mise`: Renovate only reads Docker
  release timestamps from Docker Hub, so GHCR tags skipped the cooldown and
  moved ahead of the pins. mise pushes the Docker Hub tag from the same build,
  shortly after the GitHub release is published, so the tag can mature up to
  about an hour after the pins; for that window a branch can hold mismatched
  versions until the next run. Repositories still using `ghcr.io/jdx/mise` fall
  out of the group. A new digest of the same version tag waits a day after its
  push as well. Upstream container timestamp support is tracked in
  [#2898](https://github.com/risu729/renovate-config/issues/2898).
- A package manager can impose its own safeguards. For example, mise may refuse
  to generate `mise.lock` for a tool younger than its 24-hour
  `minimum_release_age`. Manual merges and consumer overrides are not prevented
  by this preset.
- Uses Renovate's native mise and GitHub Actions managers for tool versions and
  mise-action `with.version`/`with.sha256` pins in workflows and composite
  actions.
- Reads versions of the mise registry tools `oxlint` and `oxfmt` from their own
  tags in `oxc-project/oxc` (`apps_v`/`oxlint_v` and `oxfmt_v`). Renovate looks
  both up through their aqua backends as tags of the oxc monorepo and keeps the
  tag prefix in the version, so without these rules it never proposes an update.
- Reads versions of the mise registry tool `release-plz` from its
  `release-plz-v` tags. Renovate looks it up through its GitHub backend as
  releases of the release-plz monorepo, whose tags carry the crate name, so
  without this rule it never proposes an update.
- Writes mise tool versions without a `v`, such as `jactionlint = "2.7.2"`, when
  Renovate looks the tool up as GitHub releases without its own version pattern.
  Renovate does this for mise registry tools with a GitHub backend (such as
  `aube`, `betterleaks` and `jactionlint`), for `rumdl`, and for `github:`
  tools, and otherwise copies the `v` from the release tag into the version
  (`2.0.2` became `v2.1.0`), although mise reads tags without it. Tools whose
  tags need their own pattern, such as `bun` or a `github:` tool with a
  `version_prefix` option, and other backends such as `spm:` and `ubi:` keep
  Renovate's behavior. An existing `v` is dropped at the tool's next update.
- Looks up mise `conda:` tools in the `conda-forge` channel, which mise installs
  them from by default. Renovate's mise manager passes only the package name to
  the conda datasource, and Anaconda.org has no package under a bare name, so
  without this rule every lookup fails. A tool that sets its own `channel`
  option is still looked up in `conda-forge`.
- Adds custom managers for Biome versions, hk Pkl imports, repo-checks raw URL
  imports, and other tool-specific files used in my repositories.
- Updates repo-checks raw URL pins in `hk.pkl` and in tombi configuration files
  (`tombi.toml`, `.tombi.toml`, and `.config/tombi.toml`) and its mise audit
  action in GitHub Actions workflows together in one `renovate/repo-checks`
  branch, so a consumer uses one release of the presets, the shared
  `tombi.toml` and the action.
- Updates the `python` option of mise PyPI tools, such as
  `yamllint = { version = "1.38.0", python = "3.14" }`, to the latest CPython
  minor, in a separate PR per tool (`yamllint python`) and apart from the
  `python` tool itself. Pin the minor (`3.14`), not a patch: each minor counts
  as one version, dated by its `.0` release.
- Updates Cloudflare compatibility dates in `wrangler.json`, `wrangler.jsonc`,
  `wrangler.toml`, and `cloudflare.config.ts`, using Miniflare releases. The
  TypeScript manager extracts date literals directly after `compatibilityDate:`
  without evaluating TypeScript. Use a standalone `YYYY-MM-DD` literal for
  automatic updates; imported values need manual updates.
- Leaves dependency PRs unlabeled. Consumers can still label the Dependency
  Dashboard issue independently.

Add the following to your `renovate.json` file:

```json
{
	"extends": ["github>risu729/renovate-config"]
}
```

or to use a specific version:

```json
{
	"extends": ["github>risu729/renovate-config#3.26.2"]
}
```

## Extending the preset

Use this order for new dependencies in the preset and in consumers.

1. Check the [built-in managers](https://docs.renovatebot.com/modules/manager/)
   first. Add a file pattern if an existing manager understands the dependency
   but does not discover the file.
2. For supported structured formats (JSON, YAML and TOML), use
   [JSONata](https://docs.renovatebot.com/modules/manager/jsonata/).
   Select the document and field that own the version. This keeps extraction
   independent of comments, indentation and key order.
3. Use a [regex manager](https://docs.renovatebot.com/modules/manager/regex/)
   when neither option can handle the file or update, as with Pkl imports.
   Limit the match to the relevant files and explain the constraint.

Run `renovate-config-validator --strict` on the configuration. Also test
extraction and replacement with Renovate on a representative file. Check the
package identity and the resulting diff, including unrelated values that must
stay unchanged. See the
[repo-checks integration test](test/repo-checks.integration.mts) and
[repo-checks](https://github.com/risu729/repo-checks#groups) for selecting
validation steps.

## Verifying a mise tool pin

Pin the exact release in the consumer's mise configuration. Write the version
without the release tag's leading `v`. For example, a release tagged `v2.7.2`
should produce `jactionlint = "2.7.2"`. Keep an upstream tag prefix in the
lookup or extraction rule. Keep the value written back to mise numeric for
ordinary semantic versions.

For every new tool or backend change, verify the entire update in an isolated
checkout. A successful installation checks only the current version.

1. Record the exact tool key, resolved backend, current version and a known
   newer eligible version. If already current, use an older pin in a disposable
   fixture. Match the consumer's preset version, package rules and platforms.
2. Check native extraction. Verify the manager, dependency name, package name,
   datasource and current value. Look for duplicate custom extraction.
3. Check lookup against a real release or a representative fixture. For
   example, `oxfmt_v0.83.0` belongs to oxfmt even though the repository also
   releases oxlint. Include an unrelated tag as a negative control.
4. Inspect the proposed edit. Preserve the backend and tool options. Confirm
   that the version has no leading `v` and that release age, grouping and
   automerge still match the intended dependency. A change from `mise` to
   `jdx/mise` can change rule matching even when both find the same release.
5. Regenerate the lockfile in the fixture. Review artifacts on every target,
   install the new version and run the consumer's representative command.
   A blocked cooldown or unavailable registry leaves the update unverified.

Use the [native integration tests](test/mise.integration.mts) and
[version-prefix cases](test/mise-v-prefix.integration.mts) for regression
coverage. When a backend has a version pattern of its own, verify its output
separately. The generic GitHub rule described above intentionally does not
cover every backend. If the update fails, fix the narrowest responsible rule
and test both a matching and an unaffected dependency.

## Development

Run `mise run build` to build `default.json` from `src/default.json5`. The task
reuses unchanged inputs and restores missing or modified output from its local
cache. Use `mise run --force build` to regenerate the file explicitly.

Run `mise run test` for the Bun unit tests and the Node integration tests. The
integration tests use the mise-pinned Renovate installation to extract fixtures,
apply the preset, and verify grouping and release-age checks without remote
lookups. They intentionally exercise Renovate internals so changes are caught
when its pin updates. To check another installation, set `RENOVATE_EXECUTABLE`
to its `renovate` executable.

## License

[MIT](LICENSE)
