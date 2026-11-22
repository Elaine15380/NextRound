import { useRef } from "react";
import { fireEvent, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { edgeScrollSpeed, useOutlineDragScroll } from "./outline-drag-scroll";

it("只在可视区域边缘启动滚动，并按靠近程度调整速度", () => {
  expect(edgeScrollSpeed(50, 50, 650)).toBeLessThan(0);
  expect(edgeScrollSpeed(350, 50, 650)).toBe(0);
  expect(edgeScrollSpeed(649, 50, 650)).toBeGreaterThan(0);
  expect(edgeScrollSpeed(700, 50, 650)).toBe(0);
});

it("拖动到页面底部时滚动工作区并在结束后清理", () => {
  const frames: FrameRequestCallback[] = [];
  const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => { frames.push(callback); return frames.length; });
  const cancel = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  function Demo({ active }: { active: boolean }) {
    const ref = useRef<HTMLDivElement>(null);
    useOutlineDragScroll(active, ref);
    return <main><div ref={ref}>大纲</div></main>;
  }
  const view = render(<Demo active={false} />);
  const main = view.container.querySelector("main")!;
  Object.defineProperty(main, "scrollHeight", { configurable: true, value: 1500 });
  Object.defineProperty(main, "clientHeight", { configurable: true, value: 600 });
  main.getBoundingClientRect = () => ({ top: 0, bottom: 600, left: 0, right: 500, width: 500, height: 600, x: 0, y: 0, toJSON() {} });
  main.scrollBy = vi.fn();
  view.rerender(<Demo active />);
  const drag = new Event("dragover", { bubbles: true });
  Object.defineProperty(drag, "clientY", { value: 590 });
  fireEvent(document, drag);
  frames[0]!(0);
  expect(main.scrollBy).toHaveBeenCalledWith(0, expect.any(Number));
  expect(vi.mocked(main.scrollBy).mock.calls[0]![1]).toBeGreaterThan(0);
  view.unmount();
  expect(cancel).toHaveBeenCalled();
  raf.mockRestore(); cancel.mockRestore();
});
