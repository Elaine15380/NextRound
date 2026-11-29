import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { InterviewClueSearch } from "./interview-clue-search";

const api = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ apiClient: api }));
beforeEach(() => { api.post.mockReset(); });

it("全网检索后展示来源和摘要，不自动整理内容", async () => {
  api.post.mockResolvedValue({ sources: [{ title: "面经", url: "https://example.com/post", snippet: "摘要" }] });
  render(<InterviewClueSearch projectId="p1" disabled={false} />);
  fireEvent.click(screen.getByRole("button", { name: "检索面经" }));
  expect(await screen.findByRole("link", { name: /面经/ })).toHaveAttribute("href", "https://example.com/post");
  expect(screen.getByText("摘要")).toBeInTheDocument();
  expect(api.post).toHaveBeenCalledOnce();
  expect(api.post).toHaveBeenCalledWith("/interview/projects/p1/search-clues", { limit: 20 });
  expect(screen.queryByText("待整理材料")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "整理已选内容" })).not.toBeInTheDocument();
});

it("检索失败时展示可重试的提示", async () => {
  api.post.mockRejectedValue(new Error("搜索服务暂不可用"));
  render(<InterviewClueSearch projectId="p1" disabled={false} />);
  fireEvent.click(screen.getByRole("button", { name: "检索面经" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("搜索服务暂不可用");
  expect(screen.getByRole("button", { name: "检索面经" })).toBeEnabled();
});
