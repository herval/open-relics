# Release @open-relics/react

Only the React workspace goes to npm. The root package stays private. An approved public release exposes the tarball to everyone, even if the source repository remains private. The release checklist below uses version `0.2.0`. Use a fresh version for each release.

## Build a candidate

Run from the repository root with Node 24, npm and Chrome. Set `CHROME_PATH` for another Chromium executable.

```sh
npm ci
npm run release:check
```

The check runs the validator, reader tests, examples and browser demo. The final step, `npm run test:package`, packs the React workspace and installs the tarball into a temporary React 19 app. The app typechecks with strict TypeScript, server-renders a metric and a document, then bundles the three public stylesheets with browser entry points. The package test also verifies that standalone widget bundles omit the file parsers and makes a Word file with the installed `open-relics-export` command. The check verifies the allowed files and MIT license, prints the npm integrity value and copies the tested tarball to the repository root.

[React package checks](.github/workflows/react-package.yml) runs these same checks on pull requests, pushes to main and manual dispatches. The workflow only reads the repository. Both the workflow and local check end before publication.

## Review the release

- Confirm that `packages/react/package.json` and the matching entry in `package-lock.json` have the intended version. To change the version, run `npm version patch --workspace @open-relics/react --no-git-tag-version` or select the intended semver increment. Review the diff and run the checks again.
- Inspect the contents of the exact archive. Expected files include compiled modules, declarations, styles, the MIT license, README, package manifest and the licenses of the packages that the export command's page is bundled from. Exclude app code, private examples, test fixtures, credentials and unrelated build files.
- Test the same archive in Agent Book or Cerebro with `npm install /path/to/open-relics-react-0.2.0.tgz`. Keep the temporary file reference local.

```sh
tar -tzf open-relics-react-0.2.0.tgz
npm publish ./open-relics-react-0.2.0.tgz --access public --dry-run
```

## Authorize and publish

Use an npm account with publication rights under the `@open-relics` user or organization scope and two-factor authentication enabled. See [npm's scoped package guide](https://docs.npmjs.com/creating-and-publishing-scoped-public-packages/). Run `npm login` if needed, then `npm whoami` to confirm the account. A missing package on the public registry does not establish ownership of the scope.

After approval, [publish the reviewed archive](https://docs.npmjs.com/cli/v11/commands/npm-publish) to the public npm registry.

```sh
npm publish ./open-relics-react-0.2.0.tgz --access public --registry https://registry.npmjs.org/
npm view @open-relics/react@0.2.0 dist.integrity --registry https://registry.npmjs.org/
```

Compare the registry integrity value with the one from the successful check. In each app, run `npm install --save-exact @open-relics/react@0.2.0`, confirm a clean `npm ci` succeeds and commit the app's manifest and lockfile together. If a release has a defect, pin the previous working version in affected consumers and publish a corrected version after review.
