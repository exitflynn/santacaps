# santacaps

Upload a photo and every face gets a Santa cap. Everything runs in the browser with
[ONNX Runtime Web](https://onnxruntime.ai/) (WebGPU, falling back to WASM): photos never leave the device.

## Run it

```sh
npm install
python3 scripts/fetch_hats.py   # optional: downloads + prepares the 15 PNG caps (needs Pillow, numpy)
npm run dev                     # fetches the models on first run, then starts Vite
npm run build                   # static site in dist/
```

Without the PNG caps the app still works with the 4 caps drawn for this project.

## How it works

1. **Load**: `createImageBitmap(file, { imageOrientation: 'from-image' })` applies EXIF rotation; the
   photo is downscaled to 2048 px for detection and editing. Export redraws on the full-res original.
2. **Detect**: SCRFD-500m (`det_500m.onnx`), letterboxed to 640×640 (1024 with "Find small faces").
   Gives a box and 5 keypoints per face. Decoding + NMS: `src/ml/scrfd.ts`.
3. **Landmarks**: 2d106det on a 192×192 crop around each box (`src/ml/landmarks106.ts`).
4. **Place**: `src/placement.ts` builds a face frame (eye line → roll, landmark extent → width,
   eye-to-chin → scale) and puts the hat's brim `liftRatio × eye-to-chin` above the eyes.
   Caps get a jaunty default tilt (12°) towards the side they flop to; flipping mirrors the tilt too.
5. **Edit** (`src/editor.ts`): drag caps, drag the round handle to resize/rotate, cycle cap styles
   (◀ ▶ or `[` `]`), flip (`F`), or "Mix caps" for a different cap per face. These act on the selected
   cap, or on all caps when none is selected. Then download.

Both models were checked against a Python port of InsightFace's reference post-processing:
boxes match within 0.7 px and landmarks within 0.4 px, on both the WebGPU and WASM backends.

Debugging aids: "Show detections" draws boxes, keypoints and landmarks; `?threads=1` forces
single-threaded WASM.

## Instagram profile pictures

Type an @username (or paste a profile link): the profile opens in a new tab, and you copy or save the picture
yourself, then paste it (⌘V / Ctrl+V, or the paste button) or drop it on the page. Nothing fetches from
Instagram for you: it has no public API for this and blocks requests from other sites, and working around that
would mean impersonating its app. Close-up pictures where the face fills the frame get a second detection pass
with a margin added around the image.

## Hosting

Live at <https://exitflynn.github.io/santacaps/>, deployed by `.github/workflows/deploy.yml` on every push
to `main`. The workflow downloads the face models and the PNG caps at build time.

Multi-threaded WASM needs a cross-origin isolated page (`Cross-Origin-Opener-Policy: same-origin`,
`Cross-Origin-Embedder-Policy: require-corp`). `vite.config.ts` sets these for `dev`/`preview`; GitHub Pages
can't set headers, so there the app uses WebGPU, or WASM on one thread (~1.5× slower, still fast).

## Licenses

- The code is MIT licensed (see `LICENSE`). The models and PNG caps below are not covered by it.
- **Models are not part of this repo.** `npm run models` downloads `det_500m.onnx` and `2d106det.onnx`
  from InsightFace's official `buffalo_s` release into `public/models/` (git-ignored). InsightFace's
  pretrained models are for **non-commercial research use only**. Forks that want commercial use must swap them.
- `public/hats/*.svg` (Santa, candy cane, elf, beanie) are original to this project.
- The PNG caps come from [pngimg.com](https://pngimg.com/images/holidays/santa_hat/) (CC BY-NC 4.0) and are
  downloaded by `scripts/fetch_hats.py`, not committed. The script trims each image, finds the white fur brim
  (centre, width, angle), levels slanted brims, and writes `public/hats/web/hats.json`. To add one, append its URL
  to `scripts/hats.sources.json` (with `flop` and any `override`s) and re-run.

## Next steps

- Hair segmentation for the anchor point (big hair currently leaves a gap under the cap).
- A CelebAMask-HQ face parser, to hide existing hats and handle occlusion.
