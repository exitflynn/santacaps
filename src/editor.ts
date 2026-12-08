import type { HatAsset } from './hats';
import type { Face } from './ml/types';
import type { HatPose } from './placement';
import { faceFrame, headTop } from './placement';

export interface HatInstance extends HatPose {
  id: number;
  asset: HatAsset;
  img: HTMLImageElement;
  /** Index of the face it was auto-placed on; null once the user moves it by hand. */
  faceIndex: number | null;
  /** Mirrored horizontally (about the brim centre). */
  flipped: boolean;
}

/** Longest side of the working copy we display, detect on and edit. Export uses the original. */
const WORKING_MAX = 2048;
const HANDLE_PX = 14;

type Drag =
  | { kind: 'move'; hat: HatInstance; dx: number; dy: number; startX: number; startY: number; moved: boolean }
  | { kind: 'transform'; hat: HatInstance; startAngle: number; startDist: number; startRot: number; startWidth: number };

export class Editor {
  readonly ctx: CanvasRenderingContext2D;
  /** Downscaled copy of the photo; all coordinates below are in its pixels. */
  working: HTMLCanvasElement | null = null;
  private original: ImageBitmap | null = null;
  hats: HatInstance[] = [];
  faces: Face[] = [];
  selected: HatInstance | null = null;
  debug = false;
  onChange: () => void = () => {};
  private drag: Drag | null = null;
  private nextId = 1;

  readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    canvas.addEventListener('pointerdown', (e) => this.pointerDown(e));
    canvas.addEventListener('pointermove', (e) => this.pointerMove(e));
    canvas.addEventListener('pointerup', (e) => this.pointerUp(e));
    canvas.addEventListener('pointercancel', (e) => this.pointerUp(e));
  }

  setImage(bitmap: ImageBitmap) {
    this.original?.close();
    this.original = bitmap;
    const k = Math.min(1, WORKING_MAX / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * k);
    const h = Math.round(bitmap.height * k);
    const working = document.createElement('canvas');
    working.width = w;
    working.height = h;
    const wctx = working.getContext('2d')!;
    wctx.imageSmoothingQuality = 'high';
    wctx.drawImage(bitmap, 0, 0, w, h);
    this.working = working;
    this.canvas.width = w;
    this.canvas.height = h;
    this.hats = [];
    this.faces = [];
    this.selected = null;
    this.render();
  }

  addHat(asset: HatAsset, img: HTMLImageElement, pose: HatPose, faceIndex: number | null, flipped = false): HatInstance {
    const hat: HatInstance = { id: this.nextId++, asset, img, faceIndex, flipped, ...pose };
    this.hats.push(hat);
    return hat;
  }

  removeSelected() {
    if (!this.selected) return;
    this.hats = this.hats.filter((h) => h !== this.selected);
    this.selected = null;
    this.render();
    this.onChange();
  }

  // ---- geometry --------------------------------------------------------------

  private hatScale(hat: HatInstance) {
    return hat.width / (hat.asset.brimWidth * hat.img.naturalWidth);
  }

  /**
   * The hat's drawn rectangle in its own rotated frame, in canvas pixels, relative to
   * the anchor. Flipping mirrors it about the anchor.
   */
  private localBox(hat: HatInstance) {
    const s = this.hatScale(hat);
    const w = hat.img.naturalWidth * s;
    const h = hat.img.naturalHeight * s;
    const ax = hat.flipped ? 1 - hat.asset.anchor.x : hat.asset.anchor.x;
    return { left: -ax * w, right: (1 - ax) * w, top: -hat.asset.anchor.y * h, bottom: (1 - hat.asset.anchor.y) * h };
  }

  /** Point in canvas pixels -> point in the hat's rotated frame (canvas pixels, origin at the anchor). */
  private toHatFrame(hat: HatInstance, px: number, py: number) {
    const dx = px - hat.x;
    const dy = py - hat.y;
    const c = Math.cos(-hat.rotation);
    const n = Math.sin(-hat.rotation);
    return { x: dx * c - dy * n, y: dx * n + dy * c };
  }

  /** The resize/rotate handle sits on the hat's top-right corner. */
  private handlePoint(hat: HatInstance) {
    const box = this.localBox(hat);
    const c = Math.cos(hat.rotation);
    const n = Math.sin(hat.rotation);
    return { x: hat.x + box.right * c - box.top * n, y: hat.y + box.right * n + box.top * c };
  }

  private hitHat(px: number, py: number): HatInstance | null {
    for (let i = this.hats.length - 1; i >= 0; i--) {
      const hat = this.hats[i];
      const p = this.toHatFrame(hat, px, py);
      const box = this.localBox(hat);
      if (p.x >= box.left && p.x <= box.right && p.y >= box.top && p.y <= box.bottom) return hat;
    }
    return null;
  }

  /** Canvas pixels per CSS pixel, so handles stay a constant on-screen size. */
  private pxRatio() {
    return this.canvas.width / (this.canvas.getBoundingClientRect().width || this.canvas.width);
  }

  private eventPoint(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * this.canvas.width, y: ((e.clientY - r.top) / r.height) * this.canvas.height };
  }

  // ---- interaction -----------------------------------------------------------

  private pointerDown(e: PointerEvent) {
    if (!this.working) return;
    const p = this.eventPoint(e);
    const sel = this.selected;
    if (sel) {
      const h = this.handlePoint(sel);
      if (Math.hypot(p.x - h.x, p.y - h.y) <= HANDLE_PX * 1.8 * this.pxRatio()) {
        this.drag = {
          kind: 'transform',
          hat: sel,
          startAngle: Math.atan2(p.y - sel.y, p.x - sel.x),
          startDist: Math.hypot(p.x - sel.x, p.y - sel.y) || 1,
          startRot: sel.rotation,
          startWidth: sel.width,
        };
        this.canvas.setPointerCapture(e.pointerId);
        return;
      }
    }
    const hit = this.hitHat(p.x, p.y);
    this.selected = hit;
    if (hit) {
      // Bring to front.
      this.hats = [...this.hats.filter((h) => h !== hit), hit];
      this.drag = { kind: 'move', hat: hit, dx: p.x - hit.x, dy: p.y - hit.y, startX: p.x, startY: p.y, moved: false };
      this.canvas.setPointerCapture(e.pointerId);
    }
    this.render();
    this.onChange();
  }

  private pointerMove(e: PointerEvent) {
    const d = this.drag;
    if (!d) return;
    const p = this.eventPoint(e);
    if (d.kind === 'move') {
      // Ignore jitter, so a click to select doesn't detach the cap from its face.
      if (!d.moved && Math.hypot(p.x - d.startX, p.y - d.startY) < 4 * this.pxRatio()) return;
      d.moved = true;
      d.hat.x = p.x - d.dx;
      d.hat.y = p.y - d.dy;
    } else {
      d.hat.rotation = d.startRot + Math.atan2(p.y - d.hat.y, p.x - d.hat.x) - d.startAngle;
      d.hat.width = Math.max(10, d.startWidth * (Math.hypot(p.x - d.hat.x, p.y - d.hat.y) / d.startDist));
    }
    d.hat.faceIndex = null;
    this.render();
  }

  private pointerUp(e: PointerEvent) {
    if (!this.drag) return;
    this.drag = null;
    this.canvas.releasePointerCapture(e.pointerId);
    this.onChange();
  }

  // ---- drawing ---------------------------------------------------------------

  private drawHat(ctx: CanvasRenderingContext2D, hat: HatInstance, k = 1) {
    const s = this.hatScale(hat) * k;
    ctx.save();
    ctx.translate(hat.x * k, hat.y * k);
    ctx.rotate(hat.rotation);
    ctx.scale(hat.flipped ? -s : s, s);
    ctx.drawImage(hat.img, -hat.asset.anchor.x * hat.img.naturalWidth, -hat.asset.anchor.y * hat.img.naturalHeight);
    ctx.restore();
  }

  render() {
    const { ctx, canvas } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!this.working) return;
    ctx.drawImage(this.working, 0, 0);
    if (this.debug) this.drawDebug();
    for (const hat of this.hats) this.drawHat(ctx, hat);
    if (this.selected) this.drawSelection(this.selected);
  }

  private drawSelection(hat: HatInstance) {
    const { ctx } = this;
    const r = this.pxRatio();
    const box = this.localBox(hat);
    ctx.save();
    ctx.translate(hat.x, hat.y);
    ctx.rotate(hat.rotation);
    ctx.setLineDash([6 * r, 4 * r]);
    ctx.lineWidth = 1.5 * r;
    ctx.strokeStyle = '#fff';
    ctx.strokeRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
    ctx.restore();
    const h = this.handlePoint(hat);
    ctx.beginPath();
    ctx.arc(h.x, h.y, HANDLE_PX * r * 0.6, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = 2 * r;
    ctx.strokeStyle = '#f3c568';
    ctx.stroke();
  }

  private drawDebug() {
    const { ctx } = this;
    const r = this.pxRatio();
    const kpColors = ['#00e5ff', '#00e5ff', '#ffd400', '#ff4fd8', '#ff4fd8'];
    this.faces.forEach((face, i) => {
      const [x1, y1, x2, y2] = face.box;
      ctx.lineWidth = 2 * r;
      ctx.strokeStyle = '#39ff14';
      ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
      ctx.font = `${12 * r}px system-ui, sans-serif`;
      ctx.fillStyle = '#39ff14';
      ctx.fillText(`#${i} ${face.score.toFixed(2)}`, x1, y1 - 4 * r);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      for (const p of face.lm106 ?? []) ctx.fillRect(p.x - r, p.y - r, 2 * r, 2 * r);
      face.kps.forEach((p, j) => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3 * r, 0, Math.PI * 2);
        ctx.fillStyle = kpColors[j];
        ctx.fill();
      });
      const f = faceFrame(face);
      const top = headTop(face);
      ctx.beginPath();
      ctx.moveTo(f.eyeCenter.x, f.eyeCenter.y);
      ctx.lineTo(top.x, top.y);
      ctx.strokeStyle = '#ffd400';
      ctx.setLineDash([4 * r, 3 * r]);
      ctx.stroke();
      ctx.setLineDash([]);
    });
  }

  // ---- export ----------------------------------------------------------------

  async export(type = 'image/jpeg', quality = 0.92): Promise<Blob> {
    if (!this.original || !this.working) throw new Error('no image');
    const k = this.original.width / this.working.width;
    const out = new OffscreenCanvas(this.original.width, this.original.height);
    const octx = out.getContext('2d')!;
    octx.drawImage(this.original, 0, 0);
    for (const hat of this.hats) this.drawHat(octx as unknown as CanvasRenderingContext2D, hat, k);
    return out.convertToBlob({ type, quality });
  }
}
