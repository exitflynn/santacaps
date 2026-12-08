// InsightFace 2d106det: 106 dense 2D landmarks from a face crop.
// Ported from insightface/python-package/insightface/model_zoo/landmark.py.
// The graph normalizes its own input (it starts with Sub + Mul), so it takes raw 0-255 RGB.
import type { Ort } from './runtime';
import type { Face, Point } from './types';

const SIZE = 192;

export class Landmarks106 {
  private canvas = new OffscreenCanvas(SIZE, SIZE);
  private ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;

  private ort: typeof Ort;
  private session: Ort.InferenceSession;

  constructor(ort: typeof Ort, session: Ort.InferenceSession) {
    this.ort = ort;
    this.session = session;
  }

  async run(src: CanvasImageSource, face: Face): Promise<Point[]> {
    const [x1, y1, x2, y2] = face.box;
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    // Crop 1.5x the box's long side around its centre, scaled to 192x192.
    const s = SIZE / (Math.max(x2 - x1, y2 - y1) * 1.5);
    const tx = SIZE / 2 - cx * s;
    const ty = SIZE / 2 - cy * s;

    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.setTransform(s, 0, 0, s, tx, ty);
    ctx.drawImage(src, 0, 0);
    const { data } = ctx.getImageData(0, 0, SIZE, SIZE);

    const plane = SIZE * SIZE;
    const input = new Float32Array(3 * plane);
    for (let i = 0; i < plane; i++) {
      input[i] = data[i * 4];
      input[plane + i] = data[i * 4 + 1];
      input[2 * plane + i] = data[i * 4 + 2];
    }

    const out = await this.session.run({
      [this.session.inputNames[0]]: new this.ort.Tensor('float32', input, [1, 3, SIZE, SIZE]),
    });
    const pred = out[this.session.outputNames[0]].data as Float32Array;

    // Outputs are in [-1, 1] crop space: map to crop pixels, then back to the source image.
    const points: Point[] = [];
    for (let i = 0; i < pred.length; i += 2) {
      const px = (pred[i] + 1) * (SIZE / 2);
      const py = (pred[i + 1] + 1) * (SIZE / 2);
      points.push({ x: (px - tx) / s, y: (py - ty) / s });
    }
    return points;
  }
}
