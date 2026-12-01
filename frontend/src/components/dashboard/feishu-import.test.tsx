import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { FeishuImport } from "./feishu-import";

const api = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ apiClient: api }));

it("飞书文档先预览，再确认导入", async () => {
  const url = "https://example.feishu.cn/docx/Abc123";
  api.post.mockImplementation(async (path: string) => path.endsWith("/search") ? { documents: [{ url, title: "项目资料" }], next_page: "" } : path.endsWith("/read") ? { content: "示例正文", content_hash: "abc" } : { id: "m1", title: "项目资料", filename: "飞书文档文字快照.md", resume_ids: [], project_ids: [] });
  const imported = vi.fn();
  render(<FeishuImport onBeforeImport={vi.fn().mockResolvedValue(true)} onImported={imported} onClose={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("搜索飞书文档"), { target: { value: "项目" } });
  fireEvent.click(screen.getByRole("button", { name: "搜索" }));
  fireEvent.click(await screen.findByRole("button", { name: "预览" }));
  expect(await screen.findByText("示例正文")).toBeInTheDocument();
  expect(screen.getByText("示例正文")).not.toHaveClass("max-h-64", "overflow-auto");
  expect(api.post).not.toHaveBeenCalledWith("/interview/feishu/import", expect.anything());
  fireEvent.click(screen.getByRole("button", { name: "导入项目资料" }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith("/interview/feishu/import", { url, title: "项目资料", content_hash: "abc" }));
  expect(imported).toHaveBeenCalledOnce();
});

it("更新现有资料时只显示选择原文提示", () => {
  render(<FeishuImport updateTarget="m1" onBeforeImport={vi.fn().mockResolvedValue(true)} onImported={vi.fn()} onClose={vi.fn()} />);
  expect(screen.getByText("请选择对应的原文，确认后将更新现有资料并保留关联。")).toBeInTheDocument();
  expect(screen.queryByText(/搜索并预览后导入文字快照/)).not.toBeInTheDocument();
});
