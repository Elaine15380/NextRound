import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import InterviewPage from "./page";

const mockApi = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ apiClient: mockApi }));

describe("面试工作台", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApi.get.mockImplementation(async (path: string) => {
      if (path.startsWith("/interview/projects?")) return [{ id: "project-1", company: "示例公司", position: "产品经理", job_description: "岗位描述" }];
      if (path.startsWith("/interview/facts?")) return [];
      if (path.startsWith("/interview/questions?")) return [{ id: "question-1", content: "请做自我介绍", category: "通用", source: "用户添加" }];
      return [];
    });
  });

  it("打开项目和问题库时展示真实接口数据，不自动调用模型", async () => {
    render(<InterviewPage />);
    await screen.findByText("示例公司");
    fireEvent.click(screen.getByRole("button", { name: /产品经理/ }));
    expect(screen.getByRole("heading", { name: "岗位描述" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "问题库" }));
    fireEvent.click(screen.getByRole("button", { name: /请做自我介绍/ }));
    await waitFor(() => expect(mockApi.get).toHaveBeenCalledWith("/interview/questions/question-1/sources"));
    expect(mockApi.post).not.toHaveBeenCalled();
    expect(screen.getByText("回答逐字稿")).toBeInTheDocument();
  });
});
