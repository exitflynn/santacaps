/** Gentle background snowfall. Off when the user prefers reduced motion. */
export function startSnow(canvas: HTMLCanvasElement) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const ctx = canvas.getContext('2d')!;
  const flakes = Array.from({ length: 70 }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: 0.6 + Math.random() * 1.8,
    speed: 0.00012 + Math.random() * 0.00028,
    drift: Math.random() * Math.PI * 2,
  }));
  let w = 0;
  let h = 0;
  const resize = () => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  addEventListener('resize', resize);

  const readColor = () => getComputedStyle(canvas).getPropertyValue('--snow').trim() || '#fff';
  let color = readColor();
  addEventListener('themechange', () => (color = readColor()));

  let last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(50, now - last);
    last = now;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = color;
    for (const f of flakes) {
      f.y += f.speed * dt * (0.6 + f.r / 2);
      f.drift += dt * 0.0006;
      if (f.y > 1.02) {
        f.y = -0.02;
        f.x = Math.random();
      }
      const x = (f.x + Math.sin(f.drift) * 0.01) * w;
      ctx.globalAlpha = (0.25 + f.r / 4) * 0.55;
      ctx.beginPath();
      ctx.arc(x, f.y * h, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
