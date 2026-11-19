import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import InterviewPage from "./page";

const mockApi = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ apiClient: mockApi }));

describe("面试工作台", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, "", "/interview");
    mockApi.get.mockImplementation(async (path: string) => {
      if (path.startsWith("/interview/projects?"))
        return [
          {
            id: "project-1",
            company: "示例公司",
            position: "产品经理",
            job_description: "岗位描述",
          },
        ];
      if (path.startsWith("/interview/facts?")) return [];
      if (path.startsWith("/interview/questions?"))
        return [
          { id: "question-1", content: "请做自我介绍", category: "通用", source: "用户添加", tags: ["自我介绍", "通用"] },
          { id: "question-2", content: "谈谈项目经历", category: "项目", source: "用户添加", tags: ["项目"] },
        ];
      return [];
    });
  });

  it("支持从其他页面直达岗位并在浏览器返回时恢复工作台", async () => {
    window.history.replaceState(null, "", "/interview?view=projects&project=project-1");
    render(<InterviewPage />);
    expect(await screen.findByRole("heading", { name: "岗位描述" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "问题库" }));
    expect(window.location.search).toContain("view=questions");
    window.history.replaceState(null, "", "/interview?view=projects&project=project-1");
    fireEvent.popState(window);
    expect(await screen.findByRole("heading", { name: "岗位描述" })).toBeInTheDocument();
  });

  it("打开项目和问题库时展示真实接口数据，不自动调用模型", async () => {
    render(<InterviewPage />);
    await screen.findByText("示例公司");
    fireEvent.click(screen.getByRole("button", { name: /产品经理/ }));
    expect(screen.getByRole("heading", { name: "岗位描述" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "问题库" }));
    fireEvent.click(screen.getByRole("button", { name: /请做自我介绍/ }));
    await waitFor(() =>
      expect(mockApi.get).toHaveBeenCalledWith("/interview/questions/question-1/sources"),
    );
    expect(mockApi.post).not.toHaveBeenCalled();
    expect(screen.getByText("回答逐字稿")).toBeInTheDocument();
  });
  it("按筛选顺序切换并保护未保存的回答", async () => {
    window.history.replaceState(null, "", "/interview?view=questions");
    render(<InterviewPage />);
    fireEvent.click(await screen.findByRole("button", { name: /请做自我介绍/ }));
    fireEvent.change(screen.getByLabelText("回答逐字稿"), { target: { value: "尚未保存" } });
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(screen.getByRole("button", { name: "下一题" }));
    expect(screen.getByDisplayValue("尚未保存")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "下一题" }));
    expect(screen.getByRole("heading", { name: "谈谈项目经历" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "下一题" })).toBeDisabled();
    confirm.mockRestore();
  });
  it("支持横向手势浏览下一题", async () => {
    window.history.replaceState(null, "", "/interview?view=questions");
    render(<InterviewPage />);
    fireEvent.click(await screen.findByRole("button", { name: /请做自我介绍/ }));
    const heading = screen.getByRole("heading", { name: "请做自我介绍" });
    fireEvent.touchStart(heading, { touches: [{ clientX: 200, clientY: 100 }] });
    fireEvent.touchEnd(heading, { changedTouches: [{ clientX: 80, clientY: 105 }] });
    expect(screen.getByRole("heading", { name: "谈谈项目经历" })).toBeInTheDocument();
    await waitFor(() => expect(mockApi.get).toHaveBeenCalledWith("/interview/questions/question-2/sources"));
  });
  it("项目列表按需展开新建表单，收起后保留输入", async () => {
    window.history.replaceState(null, "", "/interview?view=projects");
    render(<InterviewPage />);
    expect(await screen.findByRole("heading", { name: "我的面试" })).toBeInTheDocument();
    expect(screen.queryByLabelText("公司")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "新建面试项目" }));
    fireEvent.change(screen.getByLabelText("公司"), { target: { value: "待保存公司" } });
    fireEvent.click(screen.getByRole("button", { name: "收起新建表单" }));
    expect(screen.queryByLabelText("公司")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "新建面试项目" }));
    expect(screen.getByDisplayValue("待保存公司")).toBeInTheDocument();
  });
  it("按标签筛选问题，切换标签不改变已有数据", async () => {
    window.history.replaceState(null, "", "/interview?view=questions");
    render(<InterviewPage />);
    expect(await screen.findByRole("button", { name: /谈谈项目经历/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "#自我介绍" }));
    expect(screen.getByRole("button", { name: /请做自我介绍/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /谈谈项目经历/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "全部" }));
    expect(screen.getByRole("button", { name: /谈谈项目经历/ })).toBeInTheDocument();
  });
});
