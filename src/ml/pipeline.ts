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
    const faces = await this.detector.detect(src, opts);
    for (const face of faces) face.lm106 = await this.landmarks.run(src, face);
    return faces;
  }
}
