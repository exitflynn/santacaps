// SCRFD face detector (InsightFace det_500m). Pre/post-processing ported from
// insightface/python-package/insightface/model_zoo/scrfd.py.
import type { Ort } from './runtime';
import type { Face, Point } from './types';

const STRIDES = [8, 16, 32];
const ANCHORS_PER_CELL = 2;

export interface DetectOptions {
  /** Square input size, multiple of 32. 640 is the trained size; larger finds smaller faces. */
  inputSize?: number;
  scoreThreshold?: number;
  nmsThreshold?: number;
}

export class Scrfd {
  private ort: typeof Ort;
  private session: Ort.InferenceSession;

  constructor(ort: typeof Ort, session: Ort.InferenceSession) {
    this.ort = ort;
    this.session = session;
  }

  async detect(src: CanvasImageSource & { width: number; height: number }, opts: DetectOptions = {}): Promise<Face[]> {
    const size = opts.inputSize ?? 640;
    const scoreThr = opts.scoreThreshold ?? 0.5;
    const nmsThr = opts.nmsThreshold ?? 0.4;

    // Letterbox: keep aspect ratio, pad right/bottom with black.
    const scale = Math.min(size / src.width, size / src.height);
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(src, 0, 0, Math.round(src.width * scale), Math.round(src.height * scale));
    const { data } = ctx.getImageData(0, 0, size, size);

    // HWC RGBA uint8 -> CHW RGB float, (v - 127.5) / 128.
    const plane = size * size;
    const input = new Float32Array(3 * plane);
    for (let i = 0; i < plane; i++) {
      input[i] = (data[i * 4] - 127.5) / 128;
      input[plane + i] = (data[i * 4 + 1] - 127.5) / 128;
      input[2 * plane + i] = (data[i * 4 + 2] - 127.5) / 128;
    }

    const feeds = { [this.session.inputNames[0]]: new this.ort.Tensor('float32', input, [1, 3, size, size]) };
    const out = await this.session.run(feeds);
    // Outputs come in graph order: scores x3, boxes x3, keypoints x3 (one per stride).
    const t = this.session.outputNames.map((n) => out[n].data as Float32Array);

    const candidates: Face[] = [];
    STRIDES.forEach((stride, si) => {
      const scores = t[si];
      const boxes = t[si + 3];
      const kps = t[si + 6];
      const fw = Math.ceil(size / stride);
      for (let i = 0; i < scores.length; i++) {
        const score = scores[i];
        if (score < scoreThr) continue;
        const cell = Math.floor(i / ANCHORS_PER_CELL);
        const cx = (cell % fw) * stride;
        const cy = Math.floor(cell / fw) * stride;
        const box: Face['box'] = [
          (cx - boxes[i * 4] * stride) / scale,
          (cy - boxes[i * 4 + 1] * stride) / scale,
          (cx + boxes[i * 4 + 2] * stride) / scale,
          (cy + boxes[i * 4 + 3] * stride) / scale,
        ];
        const points: Point[] = [];
        for (let k = 0; k < 5; k++) {
          points.push({
            x: (cx + kps[i * 10 + k * 2] * stride) / scale,
            y: (cy + kps[i * 10 + k * 2 + 1] * stride) / scale,
          });
        }
        candidates.push({ score, box, kps: points });
      }
    });

    return nms(candidates, nmsThr);
  }
}

function iou(a: Face['box'], b: Face['box']): number {
  const iw = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const ih = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inter = iw * ih;
  const union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter;
  return union > 0 ? inter / union : 0;
}

function nms(faces: Face[], thr: number): Face[] {
  faces.sort((a, b) => b.score - a.score);
  const keep: Face[] = [];
  for (const f of faces) if (keep.every((k) => iou(f.box, k.box) < thr)) keep.push(f);
  return keep;
}
