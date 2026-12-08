import { defineConfig } from 'vite';

// Cross-origin isolation lets ONNX Runtime use multi-threaded WASM.
// GitHub Pages can't set headers, so there it runs WebGPU, or single-threaded WASM.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig(({ command, isPreview }) => ({
  // GitHub Pages serves the site from /santacaps/; `vite preview` mirrors that.
  base: command === 'build' || isPreview ? '/santacaps/' : '/',
  server: { headers: isolation },
  preview: { headers: isolation },
  // Pre-bundling breaks ORT's lookup of its .wasm files via import.meta.url.
  optimizeDeps: { exclude: ['onnxruntime-web'] },
}));
