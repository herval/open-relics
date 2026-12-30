# Release the npm packages

Two workspaces go to npm: `@open-relics/react`, and `@open-relics/formulas`, which has the engine that calculates formulas in the React package's sheet editor. The root package stays private. An approved public release exposes the tarball to everyone, even if the source repository remains private. The release checklist below uses version `0.3.0` of the first and `0.1.0` of the second. Use a fresh version for each release.

## Build a candidate

Run from the repository root with Node 24, npm and Chrome. Set `CHROME_PATH` for another Chromium executable.

```sh
npm ci
npm run release:check
```

The check runs the validator, reader tests, examples and browser demo. The final step, `npm run test:package`, packs both workspaces and installs the React tarball into a temporary React 19 app. The app typechecks with strict TypeScript, server-renders a metric and a document, then bundles the three public stylesheets with browser entry points. The package test also verifies that standalone widget bundles omit the file parsers and makes a Word file with the installed `open-relics-export` command. At the end the app installs the engine's tarball too, and the test verifies that it's the engine that the sheet editor is built for. The check verifies the allowed files and MIT license, prints the npm integrity values and copies the tested tarballs to the repository root.

[React package checks](.github/workflows/react-package.yml) runs these same checks on pull requests, pushes to main and manual dispatches. The workflow only reads the repository. Both the workflow and local check end before publication.

## Review the release

- Confirm that `packages/react/package.json` and the matching entry in `package-lock.json` have the intended version. To change the version, run `npm version patch --workspace @open-relics/react --no-git-tag-version` or select the intended semver increment. Review the diff and run the checks again.
- Confirm that [CHANGELOG.md](packages/react/CHANGELOG.md) has what's new in this version, and what looks different in an app that has the one before.
- Release `@open-relics/formulas` when Formualizer's version changes, and leave it as it is otherwise. The sheet editor is built for one version of the engine, so change `formualizer` in the `devDependencies` of both packages, raise the minor version of `@open-relics/formulas`, and name that in the `peerDependencies` of `@open-relics/react`. The package test fails when these differ.
- Inspect the contents of the exact archive. Expected files include compiled modules, declarations, styles, the MIT license, README, changelog, package manifest and the licenses of the packages that the export command's page and the sheet editor's calculator are bundled from. The engine's archive has `engine.wasm`, its address, both licenses, the README and the manifest. Exclude app code, private examples, test fixtures, credentials and unrelated build files.
- Test the same archives in Agent Book or Cerebro with `npm install /path/to/open-relics-react-0.3.0.tgz /path/to/open-relics-formulas-0.1.0.tgz`. Keep the temporary file references local.

```sh
tar -tzf open-relics-react-0.3.0.tgz
tar -tzf open-relics-formulas-0.1.0.tgz
npm publish ./open-relics-react-0.3.0.tgz --access public --dry-run
npm publish ./open-relics-formulas-0.1.0.tgz --access public --dry-run
```

## Authorize and publish

Use an npm account with publication rights under the `@open-relics` user or organization scope and two-factor authentication enabled. See [npm's scoped package guide](https://docs.npmjs.com/creating-and-publishing-scoped-public-packages/). Run `npm login` if needed, then `npm whoami` to confirm the account. A missing package on the public registry does not establish ownership of the scope.

After approval, [publish the reviewed archives](https://docs.npmjs.com/cli/v11/commands/npm-publish) to the public npm registry. A new version of the engine goes first, as the React package names it.

```sh
npm publish ./open-relics-formulas-0.1.0.tgz --access public --registry https://registry.npmjs.org/
npm publish ./open-relics-react-0.3.0.tgz --access public --registry https://registry.npmjs.org/
npm view @open-relics/formulas@0.1.0 dist.integrity --registry https://registry.npmjs.org/
npm view @open-relics/react@0.3.0 dist.integrity --registry https://registry.npmjs.org/
```

Compare the registry integrity values with those from the successful check. In each app, run `npm install --save-exact @open-relics/react@0.3.0`, with `@open-relics/formulas@0.1.0` where people edit sheets, confirm a clean `npm ci` succeeds and commit the app's manifest and lockfile together. If a release has a defect, pin the previous working version in affected consumers and publish a corrected version after review.
