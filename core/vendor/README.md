# TEML command

`teml.mjs` is the unmodified download from https://tools.teml.org/teml.mjs.

- Source: https://github.com/TEML-Org/teml-tools/tree/89beee1b5a9f001dfd9bd71b8c6ec67eb323c6b1
- SHA-256: `91be63f7199aab37a72a04bb15c880faed1c2fc6a8853926d6b7fad14975ddde`
- `LICENSE`: upstream Apache-2.0 licence. `LICENSE.yaml`: ISC licence from the bundled `yaml` 2.9.1 package in upstream's lockfile.

To update, check out the full commit corresponding to `node teml.mjs version` in the upstream repository. Run `npm ci` and `npm run cli` there. Verify that `out/teml.mjs` and the official download are byte-identical before replacing the command, licences, source revision and hash together.
