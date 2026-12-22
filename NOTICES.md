# Attribution

Peelroom code, original interface graphics and app icon: [MIT](LICENSE), © 2026 Peelroom contributors. The cat and landscape in `web/assets` were generated specifically for this example with OpenAI image generation. The sunglasses mask in `web/assets/glasses.png` is the saved result of selecting a detail of that cat with Apple Vision, fitting it to local colors and trimming one pixel in Peelroom. These are not sample files from another editor. No rights to third-party marks or services are granted.

The local Latin webfonts are distributed under SIL Open Font License 1.1. Their original notices and terms are part of the distribution: [Anton](web/fonts/anton-OFL.txt), [Archivo Black](web/fonts/archivo-black-OFL.txt), [Caveat](web/fonts/caveat-OFL.txt) and [DM Sans](web/fonts/dm-sans-OFL.txt). Other choices and glyph fallbacks use the operating system's fonts; no system font files are included.

Optional components are staged separately. Retain the complete notices with their files.

- [Browser packs](models/NOTICES.md): ONNX Runtime Web (MIT and accompanying third-party notices), SlimSAM (Apache-2.0; modified attention and box prompt graphs), MI-GAN (MIT weights).
- [Offline Apple picker](offline/NOTICES.md): SamKit and MobileSAM (Apache-2.0). Apple Vision, WebKit and Image Playground are system frameworks, not bundled models in the source.
- CLI browser backend and browser tests use [Playwright Core](https://github.com/microsoft/playwright) (Apache-2.0), obtained via the CLI lockfile. Node modules and browsers are not bundled.
