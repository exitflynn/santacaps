import { createSession, loadOrt, webgpuAvailable, type Backend } from './runtime';
import { Scrfd, type DetectOptions } from './scrfd';
import { Landmarks106 } from './landmarks106';
import type { Face } from './types';

const MODEL_BASE = `${import.meta.env.BASE_URL}models/`;

export class FacePipeline {
  readonly backend: Backend;
  private detector: Scrfd;
  private landmarks: Landmarks106;

  private constructor(backend: Backend, detector: Scrfd, landmarks: Landmarks106) {
    this.backend = backend;
    this.detector = detector;
    this.landmarks = landmarks;
  }

  /** Loads both models, preferring WebGPU and falling back to WASM. */
  static async load(preferred: Backend | 'auto' = 'auto'): Promise<FacePipeline> {
    const order: Backend[] =
      preferred === 'wasm' ? ['wasm'] : (await webgpuAvailable()) ? ['webgpu', 'wasm'] : ['wasm'];
    const ort = await loadOrt();
    let lastErr: unknown;
    for (const backend of order) {
      try {
        // One at a time: ORT's WebGPU backend refuses to create two sessions concurrently.
        const det = await createSession(`${MODEL_BASE}det_500m.onnx`, backend);
        const lm = await createSession(`${MODEL_BASE}2d106det.onnx`, backend);
        return new FacePipeline(backend, new Scrfd(ort, det), new Landmarks106(ort, lm));
      } catch (err) {
        console.warn(`[santa] ${backend} backend failed, trying next`, err);
        lastErr = err;
      }
    }
    throw lastErr;
  }

  async run(src: CanvasImageSource & { width: number; height: number }, opts?: DetectOptions): Promise<Face[]> {
    let faces = await this.detector.detect(src, opts);
    // A face that fills the whole frame (a close-up profile picture) is often missed:
    // try again with a margin around the image.
    if (!faces.length) faces = await this.detectPadded(src, opts);
    for (const face of faces) face.lm106 = await this.landmarks.run(src, face);
    return faces;
  }

  private async detectPadded(src: CanvasImageSource & { width: number; height: number }, opts?: DetectOptions) {
    const pad = Math.round(Math.max(src.width, src.height) * 0.4);
    const canvas = new OffscreenCanvas(src.width + 2 * pad, src.height + 2 * pad);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(src, pad, pad);
    const faces = await this.detector.detect(canvas, opts);
    for (const f of faces) {
      f.box = [f.box[0] - pad, f.box[1] - pad, f.box[2] - pad, f.box[3] - pad];
      f.kps = f.kps.map((p) => ({ x: p.x - pad, y: p.y - pad }));
    }
    return faces;
  }
}
