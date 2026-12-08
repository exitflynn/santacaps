import type * as Ort from 'onnxruntime-web/webgpu';

export type Backend = 'webgpu' | 'wasm';
export type { Ort };

// ORT is loaded with a dynamic import so it ends up in its own chunk. Its WASM
// worker threads re-import that chunk; if ORT were bundled with the app, the
// workers would also run app code and crash on `document`.
let ortModule: Promise<typeof Ort> | null = null;

export function loadOrt(): Promise<typeof Ort> {
  ortModule ??= import('onnxruntime-web/webgpu').then((ort) => {
    // Multi-threaded WASM needs a cross-origin isolated page (COOP/COEP headers).
    // Without it, ORT runs on one thread.
    const override = Number(new URLSearchParams(location.search).get('threads'));
    ort.env.wasm.numThreads =
      override > 0 ? override : self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
    return ort;
  });
  return ortModule;
}

export async function webgpuAvailable(): Promise<boolean> {
  if (!('gpu' in navigator)) return false;
  try {
    return (await (navigator as any).gpu.requestAdapter()) != null;
  } catch {
    return false;
  }
}

export async function createSession(url: string, backend: Backend): Promise<Ort.InferenceSession> {
  const ort = await loadOrt();
  return ort.InferenceSession.create(url, {
    executionProviders: [backend],
    graphOptimizationLevel: 'all',
  });
}
