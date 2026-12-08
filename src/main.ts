import './style.css';
import { Editor, type HatInstance } from './editor';
import { HATS, customHat, initHats, loadHatImage, type HatAsset } from './hats';
import { FacePipeline } from './ml/pipeline';
import type { Backend } from './ml/runtime';
import { DEFAULT_TUNING, faceFrame, placeHat, type PlacementTuning } from './placement';
import { startSnow } from './snow';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const landing = $<HTMLElement>('landing');
const editorView = $<HTMLElement>('editor');
const drop = $<HTMLLabelElement>('drop');
const statusEl = $<HTMLDivElement>('status');
const busy = $<HTMLDivElement>('busy');
const busyText = $<HTMLSpanElement>('busy-text');
const gallery = $<HTMLDivElement>('gallery');
const capName = $<HTMLParagraphElement>('cap-name');
const scopeChip = $<HTMLButtonElement>('scope');
const removeBtn = $<HTMLButtonElement>('remove');
const smallInput = $<HTMLInputElement>('small');
const debugInput = $<HTMLInputElement>('debug');
const backendSelect = $<HTMLSelectElement>('backend');

const editor = new Editor($<HTMLCanvasElement>('canvas'));
const tuning: PlacementTuning = { ...DEFAULT_TUNING };

/** Style and flip used for new caps and on re-detect. */
let hatAsset: HatAsset;
let flipDefault = false;

let pipeline: Promise<FacePipeline> = FacePipeline.load('auto');
pipeline.catch(() => {}); // reported when first used

startSnow($<HTMLCanvasElement>('snow'));

// ---- status ------------------------------------------------------------------

let statusTimer = 0;
function setStatus(text: string, error = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('error', error);
  statusEl.classList.toggle('show', !!text);
  clearTimeout(statusTimer);
  if (text && !error) statusTimer = window.setTimeout(() => statusEl.classList.remove('show'), 6000);
}

function setBusy(text: string | null) {
  busy.hidden = text == null;
  if (text) busyText.textContent = text;
}

// ---- caps ----------------------------------------------------------------------

/** What the cap controls act on: the selected cap, or every cap. */
const targets = (): HatInstance[] => (editor.selected ? [editor.selected] : editor.hats);

/** +1 if the cap's tip hangs to the right as shown on screen, -1 if left. */
const lean = (asset: HatAsset, flipped: boolean): 1 | -1 => ((asset.flop === 'left') !== flipped ? -1 : 1);

/** Re-places a cap on its face if it is still auto-placed. */
function replace(hat: HatInstance) {
  if (hat.faceIndex == null) return;
  Object.assign(hat, placeHat(editor.faces[hat.faceIndex], tuning, lean(hat.asset, hat.flipped)));
}

async function setStyle(hat: HatInstance, asset: HatAsset) {
  hat.img = await loadHatImage(asset);
  hat.asset = asset;
  replace(hat);
}

async function applyStyle(asset: HatAsset) {
  if (!editor.selected) hatAsset = asset;
  await Promise.all(targets().map((h) => setStyle(h, asset)));
  editor.render();
  refreshControls();
}

async function cycle(dir: 1 | -1) {
  const step = (a: HatAsset) => HATS[(HATS.indexOf(a) + dir + HATS.length) % HATS.length];
  if (!editor.selected) hatAsset = step(hatAsset);
  // Each cap steps from its own style, so a mixed photo stays mixed.
  await Promise.all(targets().map((h) => setStyle(h, step(h.asset))));
  editor.render();
  refreshControls();
}

function flip() {
  if (!editor.selected) flipDefault = !flipDefault;
  for (const hat of targets()) {
    hat.flipped = !hat.flipped;
    replace(hat);
  }
  editor.render();
}

async function mix() {
  // A different style per face, with every tip flopping away from the middle of the group.
  const pool = HATS.filter((h) => !h.custom);
  const xs = editor.hats.map((h) => (h.faceIndex != null ? faceFrame(editor.faces[h.faceIndex]).eyeCenter.x : h.x));
  const middle = xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  const start = Math.floor(Math.random() * pool.length);
  await Promise.all(
    editor.hats.map((hat, i) => {
      const asset = pool[(start + i * 3) % pool.length];
      const outward = editor.hats.length === 1 ? 1 : xs[i] < middle ? -1 : 1;
      hat.flipped = lean(asset, false) !== outward;
      return setStyle(hat, asset);
    }),
  );
  editor.render();
  refreshControls();
}

function renderGallery() {
  gallery.replaceChildren(
    ...HATS.map((asset) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tile';
      b.title = asset.name;
      b.setAttribute('role', 'option');
      b.dataset.id = asset.id;
      const img = document.createElement('img');
      img.src = asset.url;
      img.alt = asset.name;
      img.loading = 'lazy';
      b.append(img);
      b.addEventListener('click', () => applyStyle(asset));
      return b;
    }),
    uploadTile(),
  );
  refreshControls();
}

function uploadTile() {
  const label = document.createElement('label');
  label.className = 'tile upload';
  label.title = 'Use your own PNG';
  label.innerHTML =
    '<span><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 5v14M5 12h14"/></svg>Your PNG</span>';
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/png,image/webp,image/svg+xml';
  input.hidden = true;
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const asset = customHat(URL.createObjectURL(file), file.name.replace(/\.[^.]+$/, ''));
    try {
      await loadHatImage(asset);
      HATS.push(asset);
      renderGallery();
      await applyStyle(asset);
    } catch (err) {
      setStatus((err as Error).message, true);
    }
  });
  label.append(input);
  return label;
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function refreshControls() {
  const t = targets();
  removeBtn.disabled = !editor.selected;
  scopeChip.textContent = editor.selected ? 'Selected cap  ✕' : 'All caps';
  scopeChip.classList.toggle('selected', !!editor.selected);
  scopeChip.title = editor.selected ? 'Deselect, to change all caps' : 'Click a cap in the photo to change just that one';

  const ids = new Set(t.length ? t.map((h) => h.asset.id) : [hatAsset?.id]);
  for (const tile of gallery.querySelectorAll<HTMLElement>('.tile[data-id]')) {
    tile.setAttribute('aria-selected', String(ids.size === 1 && ids.has(tile.dataset.id!)));
  }
  const names = [...new Set(t.map((h) => h.asset.name))];
  capName.innerHTML =
    names.length > 1 ? '<b>Mixed</b> · pick one to use it everywhere' : `<b>${escapeHtml(names[0] ?? hatAsset?.name ?? '')}</b>`;
}
editor.onChange = refreshControls;

// ---- detection -------------------------------------------------------------------

async function detectAndPlace() {
  const working = editor.working;
  if (!working) return;
  setBusy('Loading face models…');
  let p: FacePipeline;
  try {
    p = await pipeline;
  } catch (err) {
    setBusy(null);
    setStatus(`Couldn't load the face models: ${(err as Error).message}`, true);
    return;
  }
  setBusy('Finding faces…');
  const t0 = performance.now();
  const faces = await p.run(working, { inputSize: smallInput.checked ? 1024 : 640 });
  const ms = Math.round(performance.now() - t0);

  editor.faces = faces;
  editor.hats = [];
  editor.selected = null;
  const img = await loadHatImage(hatAsset);
  faces.forEach((face, i) =>
    editor.addHat(hatAsset, img, placeHat(face, tuning, lean(hatAsset, flipDefault)), i, flipDefault),
  );
  editor.render();
  setBusy(null);
  refreshControls();

  const backend = p.backend === 'webgpu' ? 'WebGPU' : 'WASM';
  setStatus(
    faces.length
      ? `${faces.length} face${faces.length === 1 ? '' : 's'} · ${ms} ms · ${backend}`
      : `No faces found. Try "Find small faces", or add a cap by hand.`,
    !faces.length,
  );
  (window as any).__santa = { faces, ms, backend: p.backend };
}

async function openPhoto(file: File | undefined | null) {
  if (!file || !file.type.startsWith('image/')) return;
  try {
    // 'from-image' applies EXIF orientation, so phone photos aren't sideways.
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    landing.hidden = true;
    editorView.hidden = false;
    editor.setImage(bitmap);
    await detectAndPlace();
  } catch (err) {
    console.error(err);
    setBusy(null);
    setStatus(`Couldn't open that image: ${(err as Error).message}`, true);
  }
}

// ---- fit sliders ---------------------------------------------------------------

function slider(id: string, key: keyof PlacementTuning, fmt: (v: number) => string) {
  const input = $<HTMLInputElement>(id);
  const out = $<HTMLOutputElement>(`${id}-out`);
  const paint = () => {
    const v = Number(input.value);
    out.textContent = fmt(v);
    const pct = ((v - Number(input.min)) / (Number(input.max) - Number(input.min))) * 100;
    input.style.setProperty('--fill', `${pct}%`);
  };
  input.value = String(tuning[key]);
  paint();
  input.addEventListener('input', () => {
    tuning[key] = Number(input.value);
    paint();
    editor.hats.forEach(replace);
    editor.render();
  });
}
slider('size', 'sizeRatio', (v) => `${v.toFixed(2)}×`);
slider('lift', 'liftRatio', (v) => v.toFixed(2));
slider('tilt', 'tiltDeg', (v) => `${v}°`);

// ---- wiring ------------------------------------------------------------------------

for (const id of ['file', 'file2']) {
  const input = $<HTMLInputElement>(id);
  input.addEventListener('change', () => {
    openPhoto(input.files?.[0]);
    input.value = '';
  });
}

drop.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    $<HTMLInputElement>('file').click();
  }
});
document.addEventListener('dragover', (e) => {
  e.preventDefault();
  drop.classList.add('over');
});
document.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) drop.classList.remove('over');
});
document.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  openPhoto(e.dataTransfer?.files[0]);
});
document.addEventListener('paste', (e) => {
  const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
  if (file) openPhoto(file);
});

// ---- Instagram picture (assisted: the user copies it themselves) -------------------

const igForm = $<HTMLFormElement>('ig-form');
const igUser = $<HTMLInputElement>('ig-user');
const igError = $<HTMLParagraphElement>('ig-error');
const igSteps = $<HTMLOListElement>('ig-steps');
const igLink = $<HTMLAnchorElement>('ig-link');

igForm.addEventListener('submit', (e) => {
  e.preventDefault();
  // Accept "@name", "name" or a pasted profile URL.
  const raw = igUser.value.trim();
  const fromUrl = raw.match(/instagram\.com\/([^/?#]+)/i)?.[1];
  const name = (fromUrl ?? raw).replace(/^@/, '');
  if (!/^[A-Za-z0-9._]{1,30}$/.test(name)) {
    igError.textContent = 'Instagram usernames use letters, numbers, dots and underscores (up to 30).';
    igSteps.hidden = true;
    return;
  }
  igError.textContent = '';
  igUser.value = name;
  const url = `https://www.instagram.com/${encodeURIComponent(name)}/`;
  igLink.href = url;
  igLink.textContent = `@${name}`;
  igSteps.hidden = false;
  window.open(url, '_blank', 'noopener,noreferrer');
});

$('paste-btn').addEventListener('click', async () => {
  try {
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find((t) => t.startsWith('image/'));
      if (type) {
        const blob = await item.getType(type);
        return openPhoto(new File([blob], 'pasted', { type }));
      }
    }
    igError.textContent = 'No picture on the clipboard yet: copy your profile picture first.';
  } catch {
    igError.textContent = `Your browser blocked the paste button. Press ${isMac ? '⌘' : 'Ctrl'}+V instead, or drop the image here.`;
  }
});

const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
if (!isMac) document.querySelectorAll('kbd.mod').forEach((k) => (k.textContent = 'Ctrl'));

$('add').addEventListener('click', async () => {
  const w = editor.working;
  if (!w) return;
  const img = await loadHatImage(hatAsset);
  const tilt = (lean(hatAsset, flipDefault) * tuning.tiltDeg * Math.PI) / 180;
  const pose = { x: w.width / 2, y: w.height / 3, rotation: tilt, width: w.width * 0.3 };
  editor.selected = editor.addHat(hatAsset, img, pose, null, flipDefault);
  editor.render();
  refreshControls();
});
removeBtn.addEventListener('click', () => editor.removeSelected());
$('flip').addEventListener('click', flip);
$('mix').addEventListener('click', mix);
scopeChip.addEventListener('click', () => {
  editor.selected = null;
  editor.render();
  refreshControls();
});

document.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || !editor.working) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'Delete' || e.key === 'Backspace') editor.removeSelected();
  else if (e.key === 'f' || e.key === 'F') flip();
  else if (e.key === ']') cycle(1);
  else if (e.key === '[') cycle(-1);
  else if (e.key === 'Escape') scopeChip.click();
});

$('reset').addEventListener('click', () => detectAndPlace());
smallInput.addEventListener('change', () => detectAndPlace());
debugInput.addEventListener('change', () => {
  editor.debug = debugInput.checked;
  editor.render();
});
backendSelect.addEventListener('change', () => {
  // Wait for any load in flight: ORT can't initialise two backends at once.
  pipeline = pipeline.catch(() => null).then(() => FacePipeline.load(backendSelect.value as Backend | 'auto'));
  detectAndPlace();
});

$('download').addEventListener('click', async () => {
  editor.selected = null;
  editor.render();
  refreshControls();
  const blob = await editor.export();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'santa-cap.jpg';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
});

// ---- start -------------------------------------------------------------------------

function renderFan() {
  const fan = $<HTMLDivElement>('fan');
  const picks = HATS.slice(0, 5);
  const n = picks.length;
  fan.replaceChildren(
    ...picks.map((asset, i) => {
      const img = document.createElement('img');
      img.src = asset.url;
      img.alt = '';
      const k = i - (n - 1) / 2;
      img.style.transform = `translateX(calc(-50% + ${k} * var(--spread))) translateY(${Math.abs(k) * 14}px) rotate(${k * 11}deg) scale(${1 - Math.abs(k) * 0.08})`;
      img.style.animationDelay = `${i * 0.35}s`;
      img.style.zIndex = String(10 - Math.abs(k));
      return img;
    }),
  );
}

await initHats();
hatAsset = HATS[0];
HATS.forEach((h) => loadHatImage(h).catch(() => {})); // warm the cache so switching is instant
renderFan();
renderGallery();
