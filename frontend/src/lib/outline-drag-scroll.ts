import { useEffect, type RefObject } from "react";

export function edgeScrollSpeed(pointer: number, top: number, bottom: number): number {
  const edge = Math.min(90, (bottom - top) / 3);
  if (edge <= 0 || pointer < top || pointer > bottom) return 0;
  if (pointer < top + edge) return -Math.ceil(24 * (top + edge - pointer) / edge);
  if (pointer > bottom - edge) return Math.ceil(24 * (pointer - (bottom - edge)) / edge);
  return 0;
}

export function useOutlineDragScroll(active: boolean, outlineRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!active) return;
    const main = outlineRef.current?.closest("main");
    let pointerY: number | null = null;
    let frame = 0;
    const move = (event: DragEvent) => { pointerY = event.clientY; };
    const tick = () => {
      if (pointerY !== null) {
        const useMain = main && main.scrollHeight > main.clientHeight;
        const rect = useMain ? main.getBoundingClientRect() : null;
        const top = rect ? Math.max(0, rect.top) : 0;
        const bottom = rect ? Math.min(window.innerHeight, rect.bottom) : window.innerHeight;
        const speed = edgeScrollSpeed(pointerY, top, bottom);
        if (speed) {
          if (useMain) main.scrollBy(0, speed);
          else window.scrollBy(0, speed);
        }
      }
      frame = window.requestAnimationFrame(tick);
    };
    document.addEventListener("dragover", move, true);
    frame = window.requestAnimationFrame(tick);
    return () => { document.removeEventListener("dragover", move, true); window.cancelAnimationFrame(frame); };
  }, [active, outlineRef]);
}
