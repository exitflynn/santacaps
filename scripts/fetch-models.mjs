#!/usr/bin/env node
// Downloads the InsightFace models this app uses into public/models/.
//
// The weights are NOT covered by this repo's license: InsightFace releases its
// pretrained models for non-commercial research use only. We download them from
// the official release instead of committing them, so the licenses stay separate.
import { createWriteStream, existsSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { join } from 'node:path';

const PACK_URL = 'https://github.com/deepinsight/insightface/releases/download/v0.7/buffalo_s.zip';
const WANTED = ['det_500m.onnx', '2d106det.onnx'];
const root = new URL('..', import.meta.url).pathname;
const cacheDir = join(root, '.cache');
const outDir = join(root, 'public', 'models');
const zipPath = join(cacheDir, 'buffalo_s.zip');

if (WANTED.every((f) => existsSync(join(outDir, f)))) {
  console.log('models already present in public/models');
  process.exit(0);
}

mkdirSync(cacheDir, { recursive: true });
mkdirSync(outDir, { recursive: true });

if (!existsSync(zipPath)) {
  console.log(`downloading ${PACK_URL} (~128 MB, one time)…`);
  const res = await fetch(PACK_URL);
  if (!res.ok || !res.body) throw new Error(`download failed: ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(zipPath));
}

const tmp = join(cacheDir, 'buffalo_s');
rmSync(tmp, { recursive: true, force: true });
execFileSync('unzip', ['-o', '-q', zipPath, ...WANTED, '-d', tmp], { stdio: 'inherit' });
for (const f of WANTED) copyFileSync(join(tmp, f), join(outDir, f));
console.log(`wrote ${WANTED.join(', ')} to public/models`);
