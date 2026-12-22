# Building a clean release

The release script **does not post anything**. From a Git checkout, commit your intended source edits and run:

```sh
./scripts/publish-public.sh
```

Requires Bash, Git and Python 3.11+. A file list in `scripts/public-files.txt` is the reviewed source boundary relative to this project. Review any new files and update that list deliberately. The script verifies the committed tree, rejects unexpected paths, links or binary types, checks for common private material and writes reproducible archives without Git history or filesystem metadata:

- `dist/Peelroom-source.zip` — a self-contained source checkout, excluding runtime and model downloads.
- `dist/Peelroom-web.zip` — a static site with built-ins, original demo, fonts and notices. Serve its root, **not** the source ZIP or private working directory.
- `dist/SHA256SUMS` — checksums of the archives produced by that invocation.

`--local-packs` additionally creates `dist/Peelroom-local-web.zip` using both explicitly installed [web packs](../models/README.md). It only copies pinned, verified files and the necessary notices. Unpack locally, run `node scripts/serve.cjs` from the extracted root and open the printed URL. Model terms remain separate from the editor's MIT license. Do not upload this bundle by mistake.

For single-file use run `node scripts/standalone.cjs`. See the [main README](../README.md). Source and static archives do not contain signed apps. To distribute an Apple binary you'll need your own bundle identity and appropriate signing and provisioning.

Before any release, inspect the actual archives, test from a clean extraction, review notices and choose the deployment destination. The pattern checks cannot detect every private detail. A project file or backup may carry an original image, not just the pixels visible on the canvas.
