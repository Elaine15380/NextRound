import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useLanguage } from "./ui-language";

vi.unmock("@/lib/ui-language");
const locale = vi.hoisted(() => ({ current: "zh" }));
vi.mock("next-intl", () => ({ useLocale: () => locale.current }));

function Example() {
  const tr = useLanguage();
  return <><p>{tr("问题库", "Question bank")}</p><p>我的项目经历</p></>;
}

it("switches app text without changing user content", () => {
  locale.current = "zh";
  const { rerender } = render(<Example />);
  expect(screen.getByText("问题库")).toBeInTheDocument();
  locale.current = "en";
  rerender(<Example />);
  expect(screen.getByText("Question bank")).toBeInTheDocument();
  expect(screen.getByText("我的项目经历")).toBeInTheDocument();
});
