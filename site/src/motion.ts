const clamp = (value: number): number => Math.min(1, Math.max(0, value));

export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

export interface MotionState {
  /** Position on the page, from 0 to 1. */
  scroll: number;
  /** Pointer position, from -1 to 1. Zero with reduced motion. */
  pointerX: number;
  pointerY: number;
}

export const motion: MotionState = { scroll: 0, pointerX: 0, pointerY: 0 };

/** Gives CSS the scroll and pointer position. Call it once. */
export function startMotion(): void {
  const root = document.documentElement;
  const scenes = [...document.querySelectorAll<HTMLElement>('[data-scene]')];
  let queued = false;

  const update = (): void => {
    queued = false;
    motion.scroll = clamp(scrollY / Math.max(1, root.scrollHeight - innerHeight));
    const boxes = scenes.map(scene => scene.getBoundingClientRect());
    root.style.setProperty('--scroll', motion.scroll.toFixed(4));
    root.style.setProperty('--pointer-x', motion.pointerX.toFixed(3));
    root.style.setProperty('--pointer-y', motion.pointerY.toFixed(3));
    scenes.forEach((scene, index) => {
      const box = boxes[index];
      if (!box) return;
      scene.style.setProperty('--progress', clamp((innerHeight - box.top) / (innerHeight + box.height)).toFixed(4));
      scene.style.setProperty('--pin', clamp(-box.top / Math.max(1, box.height - innerHeight)).toFixed(4));
    });
  };
  const queue = (): void => {
    if (!queued) { queued = true; requestAnimationFrame(update); }
  };

  addEventListener('scroll', queue, { passive: true });
  addEventListener('resize', queue);
  addEventListener('pointermove', event => {
    if (reducedMotion.matches) return;
    motion.pointerX = (event.clientX / innerWidth) * 2 - 1;
    motion.pointerY = (event.clientY / innerHeight) * 2 - 1;
    queue();
  }, { passive: true });
  new ResizeObserver(queue).observe(document.body);

  const seen = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      entry.target.setAttribute('data-seen', '');
      seen.unobserve(entry.target);
    }
  }, { threshold: 0.2 });
  document.querySelectorAll('[data-reveal]').forEach(element => seen.observe(element));
  update();
}
