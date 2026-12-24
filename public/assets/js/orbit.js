/* Orbit · la mirada sigue al puntero.
   Módulo autoinicializable y sin dependencias. Solo actúa con puntero fino y sin
   «prefers-reduced-motion». Escribe dos propiedades personalizadas en cada
   svg.orbit (--orbit-look-x / --orbit-look-y, de −1 a 1); orbit.css las convierte
   en el desplazamiento de iris y rasgos, y su transición aporta la suavidad.
   No hace nada mientras el Orbit tenga .is-offscreen (lo gestiona main.js). */

const LOOK_X = '--orbit-look-x';
const LOOK_Y = '--orbit-look-y';
/* Centro de la mirada dentro del viewBox 240×280 (entre los dos ojos). */
const EYES_X = 120 / 240;
const EYES_Y = 121 / 280;
const EPSILON = 0.012;

export function initOrbit(root = document) {
  const orbits = Array.from(root.querySelectorAll('svg.orbit'));
  if (!orbits.length || typeof window.matchMedia !== 'function') return () => {};

  const motionOk = window.matchMedia('(prefers-reduced-motion: no-preference)');
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  const applied = new Map();
  let pointerX = 0;
  let pointerY = 0;
  let frame = 0;
  let listening = false;

  function release(svg) {
    if (!applied.has(svg)) return;
    svg.style.removeProperty(LOOK_X);
    svg.style.removeProperty(LOOK_Y);
    applied.delete(svg);
  }

  function update() {
    frame = 0;
    /* Lecturas primero, escrituras después: una sola pasada de layout por fotograma. */
    const targets = [];
    for (const svg of orbits) {
      if (svg.classList.contains('is-offscreen')) continue;
      const box = svg.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      const dx = pointerX - (box.left + box.width * EYES_X);
      const dy = pointerY - (box.top + box.height * EYES_Y);
      const dist = Math.hypot(dx, dy);
      /* Saturación suave: cerca del personaje la mirada apenas se mueve. */
      const reach = dist / (dist + Math.max(box.width * 0.9, 140));
      targets.push([svg, dist ? (dx / dist) * reach : 0, dist ? (dy / dist) * reach : 0]);
    }
    for (const [svg, x, y] of targets) {
      const prev = applied.get(svg);
      if (prev && Math.abs(prev[0] - x) < EPSILON && Math.abs(prev[1] - y) < EPSILON) continue;
      svg.style.setProperty(LOOK_X, x.toFixed(3));
      svg.style.setProperty(LOOK_Y, y.toFixed(3));
      applied.set(svg, [x, y]);
    }
  }

  function schedule() {
    if (!frame) frame = window.requestAnimationFrame(update);
  }

  function onMove(event) {
    if (event.pointerType === 'touch') return;
    pointerX = event.clientX;
    pointerY = event.clientY;
    schedule();
  }

  function onScroll() {
    if (applied.size) schedule();
  }

  function rest() {
    if (frame) {
      window.cancelAnimationFrame(frame);
      frame = 0;
    }
    orbits.forEach(release);
  }

  function sync() {
    const enable = motionOk.matches && finePointer.matches;
    if (enable === listening) return;
    listening = enable;
    if (enable) {
      window.addEventListener('pointermove', onMove, { passive: true });
      window.addEventListener('scroll', onScroll, { passive: true });
      document.documentElement.addEventListener('pointerleave', rest);
      window.addEventListener('blur', rest);
    } else {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('scroll', onScroll);
      document.documentElement.removeEventListener('pointerleave', rest);
      window.removeEventListener('blur', rest);
      rest();
    }
  }

  motionOk.addEventListener('change', sync);
  finePointer.addEventListener('change', sync);
  sync();

  return function destroy() {
    motionOk.removeEventListener('change', sync);
    finePointer.removeEventListener('change', sync);
    if (listening) {
      listening = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('scroll', onScroll);
      document.documentElement.removeEventListener('pointerleave', rest);
      window.removeEventListener('blur', rest);
    }
    rest();
  };
}

initOrbit();
