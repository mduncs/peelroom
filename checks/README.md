# Checking a build

The tests use isolated browser profiles, synthetic inputs and ephemeral ports. No login, cloud service, physical phone or iOS Simulator. Run from the repository root. Use Node 20+ with Chrome and `npm ci --prefix cli`. Set `PEELROOM_CHROME` if needed for custom Chromium. To add Playwright WebKit, install the matching runtime with `./cli/node_modules/.bin/playwright-core install webkit`.

```sh
node scripts/standalone.cjs
for engine in chromium webkit; do
  for test in interactions touch engine rapid reuse seam library layouts sources portable; do
    node "checks/$test.cjs" "$engine" || exit 1
  done
done
node checks/cli.cjs chromium
# Optional: set PEELROOM_APP to the path of a signed Mac app built from this checkout.
node checks/cli.cjs native
# Optional: with both browser packs staged and standard Chrome installed:
NODE_PATH="$PWD/cli/node_modules" node models/check.cjs --packs
```

`interactions` uses the photo chooser, real pointer actions and downloads. `touch` includes taps in both engines plus multi-contact input through Chromium. `layouts` checks narrow, wide, short and simulated inset bounds. `sources` checks the default frame and dropping the donor from the export. `engine` covers image editing, persistence and proxy masks. `rapid` controls the inference delay to replay bursts and cancellation. `seam` checks changed pixels inside versus outside a join. `library` tests all-or-nothing import and local recovery. `reuse` transfers a piece between mounted editors. `portable` opens the generated files without a server. `cli` tests the executable and output protection.

By default captures go to `.scratch.noindex/qa`. Override with `PEELROOM_QA`. For the CLI tests `PEELROOM_QA_TMP` overrides the test file directory. Test inputs should be expendable and private; do not commit them.

The [Mac build script](../apple/build.sh) accepts `PEELROOM_QA_HOST=1` with a separate bundle ID ending in `.qa`. Launch that build's executable with `--peelroom-probe` to run a non-activating, offscreen WebKit host test. The JSON includes `ok`, `nativeTransfer`, `painted` and `reopened`. The last flag checks prior-process restoration, so it is expected to be false on the first run. Set `PEELROOM_CAPTURE` to a fresh file for a window-free snapshot. Never ship a QA build.

These checks do not verify system permissions, physical devices, real trackpads, on-screen keyboards, third-party file providers, system share sheets, or generated content.
