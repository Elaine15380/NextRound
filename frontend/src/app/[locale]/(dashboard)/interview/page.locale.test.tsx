import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import InterviewPage from "./page";

vi.mock("@/lib/ui-language", () => ({ useLanguage: () => (_zh: string, en: string) => en }));
vi.mock("@/lib/api-client", () => ({ apiClient: {
  get: async (path: string) => path.startsWith("/interview/questions?")
    ? [{ id: "q", content: "我的真实问题", category: "通用", source: "用户添加", tags: [] }]
    : path === "/interview/tags/order" ? { paths: [] } : [],
} }));

it("英文模式显示问题库控件并保留用户原文", async () => {
  window.history.replaceState(null, "", "/en/interview?view=questions");
  render(<InterviewPage />);
  expect(await screen.findByRole("button", { name: "New question" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Import questions" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Export all questions" })).toBeInTheDocument();
  expect(screen.getByLabelText("Search questions")).toBeInTheDocument();
  expect(await screen.findByRole("heading", { name: "我的真实问题" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "New question" }));
  expect(screen.getByRole("button", { name: "Save question" })).toBeInTheDocument();
});
