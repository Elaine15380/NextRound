import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import InterviewPage from "./page";
import { ANSWER_DRAFT_KEY } from "@/lib/answer-optimization-chat";

const mockApi = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ apiClient: mockApi }));
vi.mock("@/components/dashboard/answer-editor", () => ({ default: ({ value, onChange, label }: { value: string; onChange: (value: string) => void; label?: string }) => <textarea aria-label={label || "回答逐字稿"} value={value} onChange={(event) => onChange(event.target.value)} /> }));

describe("面试工作台", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, "", "/interview");
    mockApi.get.mockImplementation(async (path: string) => {
      if (/\/projects\/[^/]+\/record$/.test(path)) return { result: "", timeline: [], rounds: [], revision: 0 };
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

  it("直接打开问题库时复用正在进行的初次加载", async () => {
    window.history.replaceState(null, "", "/interview?view=questions");
    let resolveQuestions: (value: unknown[]) => void = () => {};
    const pending = new Promise<unknown[]>((resolve) => { resolveQuestions = resolve; });
    mockApi.get.mockImplementation((path: string) => path.startsWith("/interview/questions?") ? pending : Promise.resolve(path === "/interview/tags/order" ? { paths: [] } : []));
    render(<InterviewPage />);
    await waitFor(() => expect(mockApi.get.mock.calls.filter(([path]) => path.startsWith("/interview/questions?"))).toHaveLength(1));
    resolveQuestions([]);
    expect(await screen.findByLabelText("问题大纲")).toBeInTheDocument();
    expect(mockApi.get.mock.calls.filter(([path]) => path.startsWith("/interview/questions?"))).toHaveLength(1);
  });

  it("页面滚动时大纲随可用空间变高，仍可独立滚动", async () => {
    let outlineTop = 300;
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const top = this.getAttribute("aria-label") === "问题大纲" ? outlineTop : this.classList.contains("md:sticky") ? outlineTop - 20 : 0;
      return { top, bottom: 750, left: 0, right: 500, width: 500, height: 750 - top, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    });
    try {
      render(<main><InterviewPage /></main>);
      fireEvent.click(screen.getByRole("button", { name: "问题库" }));
      const outline = await screen.findByLabelText("问题大纲");
      await waitFor(() => expect(outline).toHaveStyle({ maxHeight: "414px", overflowY: "auto" }));
      outlineTop = 140;
      const main = outline.closest("main")!;
      main.scrollTop = 30;
      fireEvent.scroll(main);
      await waitFor(() => expect(outline).toHaveStyle({ maxHeight: "574px" }));
      expect(outline.parentElement).toHaveClass("md:top-4");
      expect(outline.parentElement).toHaveStyle({ transform: "translateY(-24px)" });
    } finally { rect.mockRestore(); }
  });

  it("打开问题编辑时页面回到顶部，不改变大纲滚动位置", async () => {
    window.history.replaceState(null, "", "/interview?view=questions");
    render(<main><InterviewPage /></main>);
    const question = await screen.findByRole("heading", { name: "谈谈项目经历" });
    const outline = screen.getByLabelText("问题大纲");
    const main = outline.closest("main")!;
    main.scrollTop = 900;
    outline.scrollTop = 120;

    fireEvent.click(within(question.closest("article")!).getByRole("button", { name: "编辑问题" }));

    expect(await screen.findByLabelText("回答逐字稿")).toBeInTheDocument();
    expect(main.scrollTop).toBe(0);
    expect(outline.scrollTop).toBe(120);
  });

  it("问题库无需等待岗位列表，也不加载岗位记录", async () => {
    window.history.replaceState(null, "", "/interview?view=questions&project=project-1");
    let resolveProjects: (value: unknown[]) => void = () => {};
    const pending = new Promise<unknown[]>((resolve) => { resolveProjects = resolve; });
    mockApi.get.mockImplementation((path: string) => {
      if (path.startsWith("/interview/projects?")) return pending;
      if (path.startsWith("/interview/questions?")) return Promise.resolve([{ id: "q1", content: "问题", category: "通用", source: "用户添加", tags: [] }]);
      return Promise.resolve(path === "/interview/tags/order" ? { paths: [] } : []);
    });
    render(<InterviewPage />);
    expect(await screen.findByLabelText("问题大纲")).toBeInTheDocument();
    expect(mockApi.get).toHaveBeenCalledWith("/interview/questions?skip=0&limit=500");
    expect(mockApi.get).toHaveBeenCalledWith("/interview/answers?skip=0&limit=500");
    expect(mockApi.get.mock.calls.some(([path]) => path.startsWith("/interview/sessions?") || path.startsWith("/interview/projects/project-1/answers?"))).toBe(false);
    resolveProjects([]);
  });

  it("支持从其他页面直达岗位并在浏览器返回时恢复工作台", async () => {
    window.history.replaceState(null, "", "/interview?view=projects&project=project-1");
    render(<InterviewPage />);
    expect(await screen.findByRole("heading", { name: "岗位描述" }, { timeout: 10000 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "问题库" }));
    expect(window.location.search).toContain("view=questions");
    window.history.replaceState(null, "", "/interview?view=projects&project=project-1");
    fireEvent.popState(window);
    expect(await screen.findByRole("heading", { name: "岗位描述" }, { timeout: 10000 })).toBeInTheDocument();
  });

  it("已有面试可更换关联简历，不展示项目经历列表", async () => {
    window.history.replaceState(null, "", "/interview?view=projects&project=project-1");
    const original = mockApi.get.getMockImplementation()!;
    let linked = "resume-1";
    mockApi.get.mockImplementation((path: string) => path.startsWith("/interview/resumes?")
      ? Promise.resolve([{ id: "resume-1", title: "简历 A", project_ids: linked === "resume-1" ? ["project-1"] : [] }, { id: "resume-2", title: "简历 B", project_ids: linked === "resume-2" ? ["project-1"] : [] }])
      : original(path));
    mockApi.put.mockImplementation(async (_path: string, body: { resume_id: string }) => { linked = body.resume_id; return body; });
    render(<InterviewPage />);
    const select = await screen.findByRole("combobox", { name: "关联简历" });
    await waitFor(() => expect(select).toHaveValue("resume-1"));
    fireEvent.change(select, { target: { value: "resume-2" } });
    await waitFor(() => expect(mockApi.put).toHaveBeenCalledWith("/interview/projects/project-1/resume", { resume_id: "resume-2" }));
    await waitFor(() => expect(select).toHaveValue("resume-2"));
    expect(screen.queryByText("包含的项目：")).not.toBeInTheDocument();
  });

  it("打开项目和问题库时展示真实接口数据，不自动调用模型", async () => {
    render(<InterviewPage />);
    await screen.findByTitle("示例公司");
    fireEvent.click(screen.getByRole("button", { name: /产品经理/ }));
    expect(await screen.findByRole("heading", { name: "岗位描述" }, { timeout: 10000 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "问题库" }));
    fireEvent.click(screen.getAllByRole("button", { name: "请做自我介绍" })[0]!);
    fireEvent.click(within((await screen.findAllByRole("heading", { name: "请做自我介绍" }))[0]!.closest("article")!).getByRole("button", { name: "编辑问题" }));
    await waitFor(() =>
      expect(mockApi.get).toHaveBeenCalledWith("/interview/questions/question-1/sources"),
    );
    expect(mockApi.post).not.toHaveBeenCalled();
    expect(await screen.findByLabelText("回答逐字稿")).toBeInTheDocument();
  });
  it("按筛选顺序切换并保护未保存的回答", async () => {
    window.history.replaceState(null, "", "/interview?view=questions");
    render(<InterviewPage />);
    fireEvent.click((await screen.findAllByRole("button", { name: "请做自我介绍" }))[0]!);
    fireEvent.click(within((await screen.findAllByRole("heading", { name: "请做自我介绍" }))[0]!.closest("article")!).getByRole("button", { name: "编辑问题" }));
    await waitFor(() => expect(screen.getByLabelText("回答逐字稿")).toBeEnabled());
    fireEvent.change(screen.getByLabelText("回答逐字稿"), { target: { value: "尚未保存" } });
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(false).mockReturnValueOnce(true);
    expect(window.dispatchEvent(new Event("nextround:language-change", { cancelable: true }))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "返回阅读视图" }));
    expect(screen.getByDisplayValue("尚未保存")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "返回阅读视图" }));
    expect(screen.queryByLabelText("回答逐字稿")).not.toBeInTheDocument();
    confirm.mockRestore();
  });
  it("可编辑问题标题，AI 优化作为独立按钮", async () => {
    window.history.replaceState(null, "", "/interview?view=questions");
    mockApi.patch.mockResolvedValue({ id: "question-1", content: "更新后的问题", category: "通用", source: "用户添加", tags: ["自我介绍", "通用"] });
    render(<InterviewPage />);
    fireEvent.click((await screen.findAllByRole("button", { name: "请做自我介绍" }))[0]!);
    fireEvent.click(within((await screen.findAllByRole("heading", { name: "请做自我介绍" }))[0]!.closest("article")!).getByRole("button", { name: "编辑问题" }));
    fireEvent.click(await screen.findByRole("button", { name: "编辑问题" }));
    fireEvent.change(screen.getByLabelText("问题标题"), { target: { value: "更新后的问题" } });
    fireEvent.click(screen.getByRole("button", { name: "保存问题" }));
    await waitFor(() => expect(mockApi.patch).toHaveBeenCalledWith("/interview/questions/question-1", { content: "更新后的问题" }));
    expect(await screen.findByRole("heading", { name: "更新后的问题" })).toBeInTheDocument();
    expect(screen.queryByLabelText("真实补充或修改想法")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "AI 优化" })).toBeDisabled();
    expect(mockApi.post).not.toHaveBeenCalled();
  });
  it("在原标签位置管理标签，无重复展示", async () => {
    window.history.replaceState(null, "", "/interview?view=questions");
    mockApi.patch.mockResolvedValue({ id: "question-1", content: "请做自我介绍", category: "通用", source: "用户添加", tags: ["自我介绍", "通用", "新增"] });
    render(<InterviewPage />);
    fireEvent.click((await screen.findAllByRole("button", { name: "请做自我介绍" }))[0]!);
    fireEvent.click(within((await screen.findAllByRole("heading", { name: "请做自我介绍" }))[0]!.closest("article")!).getByRole("button", { name: "编辑问题" }));
    const tags = screen.getByLabelText("问题标签");
    fireEvent.click(within(tags).getByRole("button", { name: "管理标签" }));
    expect(within(tags).getAllByText("#自我介绍")).toHaveLength(1);
    expect(within(tags).getByRole("button", { name: "移除标签 自我介绍" })).toBeInTheDocument();
    fireEvent.change(within(tags).getByLabelText("添加标签"), { target: { value: "新增" } });
    fireEvent.keyDown(within(tags).getByLabelText("添加标签"), { key: "Enter" });
    await waitFor(() => expect(mockApi.patch).toHaveBeenCalledWith("/interview/questions/question-1", { tags: ["自我介绍", "通用", "新增"] }));
    fireEvent.click(within(tags).getByRole("button", { name: "完成" }));
    expect(within(tags).queryByLabelText("添加标签")).not.toBeInTheDocument();
  });
  it("管理标签可模糊查找并选择已有标签", async () => {
    window.history.replaceState(null, "", "/interview?view=questions");
    mockApi.patch.mockResolvedValue({ id: "question-1", content: "请做自我介绍", category: "通用", source: "用户添加", tags: ["自我介绍", "通用", "项目"] });
    render(<InterviewPage />);
    fireEvent.click((await screen.findAllByRole("button", { name: "请做自我介绍" }))[0]!);
    fireEvent.click(within((await screen.findAllByRole("heading", { name: "请做自我介绍" }))[0]!.closest("article")!).getByRole("button", { name: "编辑问题" }));
    fireEvent.click(screen.getByRole("button", { name: "管理标签" }));
    const input = screen.getByRole("combobox", { name: "添加标签" });
    fireEvent.focus(input);
    expect(screen.getByRole("option", { name: "#项目" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "#通用" })).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: "目" } });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(mockApi.patch).toHaveBeenCalledWith("/interview/questions/question-1", { tags: ["自我介绍", "通用", "项目"] }));
  });
  it("修改已有回答并更新原版本", async () => {
    window.history.replaceState(null, "", "/interview?view=questions");
    const baseGet = mockApi.get.getMockImplementation()!;
    mockApi.get.mockImplementation((path: string) => path.startsWith("/interview/questions/question-1/answers?") ? Promise.resolve([{ id: "answer-1", question_id: "question-1", title: "原版", content: "原来的回答", project_id: null }]) : baseGet(path));
    mockApi.patch.mockResolvedValue({ id: "answer-1" });
    render(<InterviewPage />);
    fireEvent.click((await screen.findAllByRole("button", { name: "请做自我介绍" }))[0]!);
    fireEvent.click(within((await screen.findAllByRole("heading", { name: "请做自我介绍" }))[0]!.closest("article")!).getByRole("button", { name: "编辑问题" }));
    fireEvent.click(await screen.findByRole("button", { name: "原版 · 基础版" }));
    await waitFor(() => expect(screen.getByLabelText("回答逐字稿")).toHaveValue("原来的回答"));
    fireEvent.change(screen.getByLabelText("回答逐字稿"), { target: { value: "修改后的回答" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(mockApi.patch).toHaveBeenCalledWith("/interview/questions/question-1/answers/answer-1", { title: "原版", content: "修改后的回答", project_id: null }));
    expect(screen.getByRole("button", { name: "原版 · 基础版" })).toBeInTheDocument();
  });
  it("从对话返回时恢复未保存的回答草稿", async () => {
    window.history.replaceState(null, "", "/interview?view=questions&question=question-1");
    sessionStorage.setItem(`${ANSWER_DRAFT_KEY}:question-1`, JSON.stringify({ questionId: "question-1", answer: "未保存的回答", versionTitle: "草稿", selectedAnswerId: "", projectId: "", dirty: true }));
    render(<InterviewPage />);
    await screen.findByLabelText("回答逐字稿");
    expect(screen.getByLabelText("回答逐字稿")).toHaveValue("未保存的回答");
    fireEvent.click(screen.getByRole("button", { name: "修改版本信息" }));
    expect(screen.getByLabelText("版本名称")).toHaveValue("草稿");
    expect(screen.getByText("有未保存的修改")).toBeInTheDocument();
    sessionStorage.removeItem(`${ANSWER_DRAFT_KEY}:question-1`);
  });
  it("默认填入基础版，并仅在新建版本时创建记录", async () => {
    window.history.replaceState(null, "", "/interview?view=questions&question=question-1");
    const baseGet = mockApi.get.getMockImplementation()!;
    mockApi.get.mockImplementation((path: string) => path.startsWith("/interview/questions/question-1/answers?") ? Promise.resolve([{ id: "base", question_id: "question-1", title: "基础版", content: "**基础内容 **", project_id: null }, { id: "other", question_id: "question-1", title: "岗位版", content: "岗位内容", project_id: null }]) : baseGet(path));
    mockApi.post.mockResolvedValue({ id: "new" });
    render(<InterviewPage />);
    await waitFor(() => expect(screen.getByLabelText("回答逐字稿")).toHaveValue("**基础内容 **"));
    expect(screen.queryByRole("button", { name: "上一题" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "下一题" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "＋ 新建版本" }));
    fireEvent.change(screen.getByLabelText("版本名称"), { target: { value: "新岗位版" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(mockApi.post).toHaveBeenCalledWith("/interview/questions/question-1/answers", { title: "新岗位版", content: "**基础内容 **", project_id: null }));
  });
  it("支持横向手势浏览下一题", async () => {
    window.history.replaceState(null, "", "/interview?view=questions");
    render(<InterviewPage />);
    fireEvent.click((await screen.findAllByRole("button", { name: "请做自我介绍" }))[0]!);
    fireEvent.click(within((await screen.findAllByRole("heading", { name: "请做自我介绍" }))[0]!.closest("article")!).getByRole("button", { name: "编辑问题" }));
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
    expect((await screen.findAllByRole("button", { name: "谈谈项目经历" }))[0]).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "#自我介绍" }));
    expect(screen.getByRole("heading", { name: "请做自我介绍" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "谈谈项目经历" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "全部" }));
    expect(screen.getByRole("heading", { name: "谈谈项目经历" })).toBeInTheDocument();
  });
  it("可调整问题顺序并发送保存请求", async () => {
    window.history.replaceState(null, "", "/interview?view=questions");
    mockApi.get.mockImplementation(async (path: string) => path.startsWith("/interview/questions?") ? [{ id: "question-1", content: "请做自我介绍", category: "通用", source: "用户添加", tags: ["同组"] }, { id: "question-2", content: "谈谈项目经历", category: "项目", source: "用户添加", tags: ["同组"] }] : []);
    mockApi.post.mockResolvedValue({ updated: true });
    render(<InterviewPage />);
    const handle = (await screen.findAllByRole("button", { name: "调整问题顺序：谈谈项目经历" }))[0]!;
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    await waitFor(() => expect(mockApi.post).toHaveBeenCalledWith("/interview/questions/reorder", { question_id: "question-2", target_id: "question-1", position: "before" }));
  });
  it("拖动问题到另一题后保存顺序", async () => {
    window.history.replaceState(null, "", "/interview?view=questions");
    mockApi.get.mockImplementation(async (path: string) => path.startsWith("/interview/questions?") ? [{ id: "question-1", content: "请做自我介绍", category: "通用", source: "用户添加", tags: ["同组"] }, { id: "question-2", content: "谈谈项目经历", category: "项目", source: "用户添加", tags: ["同组"] }] : []);
    mockApi.post.mockResolvedValue({ updated: true });
    render(<InterviewPage />);
    const handle = (await screen.findAllByRole("button", { name: "调整问题顺序：请做自我介绍" }))[0]!;
    fireEvent.dragStart(handle, { dataTransfer: { effectAllowed: "", setData: vi.fn() } });
    const target = screen.getAllByRole("button", { name: "谈谈项目经历" })[0]!.parentElement!;
    fireEvent.dragOver(target);
    expect(target).toHaveClass("border-b-primary");
    fireEvent.drop(target);
    await waitFor(() => expect(mockApi.post).toHaveBeenCalledWith("/interview/questions/reorder", { question_id: "question-1", target_id: "question-2", position: "after" }));
  });
  it("层级标签支持按父标签和子标签筛选", async () => {
    window.history.replaceState(null, "", "/interview?view=questions");
    mockApi.get.mockImplementation(async (path: string) => {
      if (path.startsWith("/interview/questions?")) return [
        { id: "q1", content: "问题甲", category: "通用", source: "用户导入", tags: ["项目类问题/美团医药流量治理"] },
        { id: "q2", content: "问题乙", category: "通用", source: "用户导入", tags: ["项目类问题/另一个项目"] },
        { id: "q3", content: "问题丙", category: "通用", source: "用户导入", tags: ["主观类问题"] },
      ];
      return [];
    });
    render(<InterviewPage />);
    fireEvent.click(await screen.findByRole("button", { name: "#项目类问题" }));
    expect(screen.getByRole("heading", { name: "问题甲" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "问题乙" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "问题丙" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "收起标签 项目类问题" }));
    expect(screen.queryByRole("button", { name: "#项目类问题/美团医药流量治理" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "展开标签 项目类问题" }));
    fireEvent.click(screen.getByRole("button", { name: "#项目类问题/美团医药流量治理" }));
    expect(screen.getByRole("heading", { name: "问题甲" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "问题乙" })).not.toBeInTheDocument();
  });
  it("重命名标签时通过一次请求更新标签树", async () => {
    window.history.replaceState(null, "", "/interview?view=questions");
    mockApi.get.mockImplementation(async (path: string) => path.startsWith("/interview/questions?") ? [{ id: "q1", content: "项目背景", category: "通用", source: "导入", tags: ["项目/旧/子级"] }] : []);
    mockApi.post.mockResolvedValue({ new_path: "项目/新", updated_questions: 1 });
    render(<InterviewPage />);
    fireEvent.doubleClick(await screen.findByRole("button", { name: "#项目/旧" }));
    fireEvent.change(screen.getByLabelText("标签 项目/旧 的新名称"), { target: { value: "新" } });
    fireEvent.keyDown(screen.getByLabelText("标签 项目/旧 的新名称"), { key: "Enter" });
    await waitFor(() => expect(mockApi.post).toHaveBeenCalledWith("/interview/tags/rename", { old_path: "项目/旧", new_name: "新" }));
  });
  it("大纲将问题放在所属标签内，并支持收起和未分类", async () => {
    window.history.replaceState(null, "", "/interview?view=questions");
    mockApi.get.mockImplementation(async (path: string) => path.startsWith("/interview/questions?") ? [
      { id: "q1", content: "多标签问题", category: "通用", source: "导入", tags: ["项目/子类", "其他"] },
      { id: "q2", content: "没有标签的问题", category: "通用", source: "导入", tags: [] },
    ] : []);
    render(<InterviewPage />);
    expect(await screen.findByLabelText("问题大纲")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "多标签问题" })).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "收起标签 项目/子类" }));
    expect(screen.getAllByRole("button", { name: "多标签问题" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "未分类" }));
    expect(screen.getByRole("heading", { name: "没有标签的问题" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "多标签问题" })).not.toBeInTheDocument();
    fireEvent.doubleClick(screen.getByRole("button", { name: "#项目" }));
    fireEvent.keyDown(screen.getByLabelText("标签 项目 的新名称"), { key: "Escape" });
    expect(screen.queryByLabelText("标签 项目 的新名称")).not.toBeInTheDocument();
    expect(mockApi.post).not.toHaveBeenCalled();
  });
  it("同级标签可拖动排序并保存，子标签保持在父标签下", async () => {
    window.history.replaceState(null, "", "/interview?view=questions");
    mockApi.get.mockImplementation(async (path: string) => {
      if (path === "/interview/tags/order") return { paths: ["项目", "其他", "项目/子类"] };
      if (path.startsWith("/interview/questions?")) return [{ id: "q1", content: "问题", category: "通用", source: "导入", tags: ["项目/子类", "其他"] }];
      return [];
    });
    mockApi.post.mockResolvedValue({ paths: ["项目/子类", "其他", "项目"] });
    render(<InterviewPage />);
    const handle = await screen.findByRole("button", { name: "调整标签顺序：项目" });
    await waitFor(() => expect(screen.getByRole("button", { name: "#项目" }).compareDocumentPosition(screen.getByRole("button", { name: "#其他" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy());
    fireEvent.dragStart(handle, { dataTransfer: { effectAllowed: "", setData: vi.fn() } });
    const target = screen.getByRole("button", { name: "#其他" }).parentElement!;
    fireEvent.dragOver(target);
    expect(target).toHaveClass("border-b-primary");
    fireEvent.drop(target);
    await waitFor(() => expect(mockApi.post).toHaveBeenCalledWith("/interview/tags/reorder", { parent: "", paths: ["其他", "项目"] }));
    expect(screen.getByRole("button", { name: "#项目" }).compareDocumentPosition(screen.getByRole("button", { name: "#项目/子类" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it("点击标签后右侧连续展示匹配问题及全部回答版本", async () => {
    window.history.replaceState(null, "", "/interview?view=questions");
    mockApi.get.mockImplementation(async (path: string) => {
      if (path.startsWith("/interview/projects?")) return [{ id: "p1", company: "示例公司", position: "产品", job_description: "JD" }];
      if (path.startsWith("/interview/questions?")) return [
        { id: "q1", content: "项目背景", category: "项目", source: "用户导入", tags: ["项目/示例"] },
        { id: "q2", content: "项目难点", category: "项目", source: "用户导入", tags: ["项目/示例"] },
        { id: "q3", content: "其他问题", category: "其他", source: "用户导入", tags: ["其他"] },
      ];
      if (path.startsWith("/interview/answers?")) return [
        { id: "a1", question_id: "q1", title: "基础版", content: "第一份回答", project_id: null },
        { id: "a2", question_id: "q1", title: "岗位版", content: "第二份回答", project_id: "p1" },
        { id: "a3", question_id: "q2", title: "复盘版", content: "第三份回答", project_id: null },
      ];
      return [];
    });
    render(<InterviewPage />);
    fireEvent.click(await screen.findByRole("button", { name: "#项目/示例" }));
    const first = (await screen.findByRole("heading", { name: "项目背景" })).closest("article")!;
    expect(within(first).getByText("第一份回答")).toBeInTheDocument();
    expect(within(first).getByText("第二份回答")).toBeInTheDocument();
    expect(within(first).getByText("岗位版")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "项目难点" })).toBeInTheDocument();
    expect(screen.getByText("第三份回答")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "其他问题" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "#项目" })).toHaveClass("text-base", "font-semibold");
    expect(screen.getByRole("button", { name: "#项目/示例" })).toHaveClass("text-[15px]", "font-medium");
    const outline = screen.getByLabelText("问题大纲");
    expect(outline).toHaveStyle({ overflowY: "auto", overscrollBehavior: "contain" });
    const readingPaper = first.parentElement;
    first.scrollIntoView = vi.fn();
    fireEvent.click(within(outline).getByRole("button", { name: "项目背景" }));
    expect(first.scrollIntoView).toHaveBeenCalledWith({ behavior: "instant", block: "start" });
    fireEvent.click(within(outline).getByRole("button", { name: "项目背景" }));
    expect(first.scrollIntoView).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("heading", { name: "项目背景" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "项目难点" })).toBeInTheDocument();
    expect(screen.getByText("第一份回答")).toBeInTheDocument();
    expect(screen.getByText("第二份回答")).toBeInTheDocument();
    expect(screen.queryByLabelText("回答逐字稿")).not.toBeInTheDocument();
    fireEvent.click(within(first).getByRole("button", { name: "编辑问题" }));
    expect(await screen.findByLabelText("回答逐字稿")).toBeInTheDocument();
    expect(screen.getByLabelText("回答逐字稿").closest(".max-w-4xl")).not.toHaveClass("bg-background", "shadow-sm", "border");
    expect(readingPaper).not.toHaveClass("bg-background", "shadow-sm", "border");
  });
  it("准备问题自动显示关联简历，并且新建项目可选择简历", async () => {
    window.history.replaceState(null, "", "/interview?view=projects&project=project-1");
    mockApi.get.mockImplementation(async (path: string) => {
      if (path.startsWith("/interview/projects?")) return [{ id: "project-1", company: "示例公司", position: "产品经理", job_description: "JD" }];
      if (path.startsWith("/interview/resumes?")) return [{ id: "resume-1", title: "产品版简历", project_id: "project-1", project_ids: ["project-1"] }];
      if (/\/record$/.test(path)) return { result: "", timeline: [], rounds: [], revision: 0 };
      return [];
    });
    mockApi.post.mockResolvedValue({ questions: [] });
    render(<InterviewPage />);
    fireEvent.click(await screen.findByRole("button", { name: "准备问题" }));
    expect(await screen.findByText("已关联简历：产品版简历")).toBeInTheDocument();
    expect(screen.queryByLabelText("选择本次使用的简历（可选）")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "根据岗位生成问题" }));
    await waitFor(() => expect(mockApi.post).toHaveBeenCalledWith("/interview/projects/project-1/suggest-questions", { fact_ids: [] }));
  });
  it("在面试项目中手动添加问题时保存标签", async () => {
    window.history.replaceState(null, "", "/interview?view=projects&project=project-1");
    mockApi.post.mockResolvedValue({ id: "new-question" });
    render(<InterviewPage />);
    fireEvent.click(await screen.findByRole("button", { name: "准备问题" }));
    fireEvent.change(screen.getByLabelText("手动添加或编辑问题"), { target: { value: "介绍项目背景" } });
    fireEvent.change(screen.getByLabelText("标签（可选，多个标签用逗号分隔）"), { target: { value: "#项目/示例，产品, 产品" } });
    fireEvent.click(screen.getByRole("button", { name: "确认并加入问题库" }));
    await waitFor(() => expect(mockApi.post).toHaveBeenCalledWith("/interview/questions", {
      content: "介绍项目背景", category: "通用", source: "用户添加", tags: ["项目/示例", "产品"],
    }));
  });
  it("手动添加问题时可模糊选择已有标签并保存", async () => {
    window.history.replaceState(null, "", "/interview?view=projects&project=project-1");
    mockApi.post.mockResolvedValue({ id: "new-question" });
    render(<InterviewPage />);
    fireEvent.click(await screen.findByRole("button", { name: "准备问题" }));
    expect(screen.getByRole("button", { name: "检索面经" })).toBeInTheDocument();
    expect(screen.queryByText("待整理材料")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("手动添加或编辑问题"), { target: { value: "介绍项目" } });
    const tags = screen.getByRole("combobox", { name: "标签（可选，多个标签用逗号分隔）" });
    fireEvent.focus(tags);
    fireEvent.change(tags, { target: { value: "目" } });
    expect(screen.getByRole("option", { name: "#项目" })).toBeInTheDocument();
    fireEvent.keyDown(tags, { key: "ArrowDown" });
    fireEvent.keyDown(tags, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "确认并加入问题库" }));
    await waitFor(() => expect(mockApi.post).toHaveBeenCalledWith("/interview/questions", expect.objectContaining({ content: "介绍项目", tags: ["项目"] })));
  });
  it("面试复盘按轮次展示转写文件入口，不显示额外的复盘编辑区", async () => {
    window.history.replaceState(null, "", "/interview?view=projects&project=project-1");
    const baseGet = mockApi.get.getMockImplementation()!;
    mockApi.get.mockImplementation((path: string) => /\/record$/.test(path) ? Promise.resolve({ result: "", timeline: [], rounds: [{ id: "round-1", name: "一面", date: null, result: "", questions: "", summary: "", session_id: null }], revision: 0 }) : baseGet(path));
    render(<InterviewPage />);
    fireEvent.click(await screen.findByRole("button", { name: "面试复盘" }));
    expect(await screen.findByLabelText("上传面试文字文件")).toHaveAttribute("type", "file");
    expect(screen.getByLabelText("本轮总结")).toBeInTheDocument();
    expect(screen.queryByLabelText("面试转写文本")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "生成整场复盘" })).not.toBeInTheDocument();
  });
  it("操作失败的提示可以关闭，切换模块也会清除", async () => {
    window.history.replaceState(null, "", "/interview?view=projects");
    mockApi.post.mockRejectedValue(new Error("请求失败，请稍后重试"));
    render(<InterviewPage />);
    fireEvent.click(await screen.findByRole("button", { name: "新建面试项目" }));
    fireEvent.change(screen.getByLabelText("公司"), { target: { value: "公司" } });
    fireEvent.change(screen.getByLabelText("岗位"), { target: { value: "岗位" } });
    fireEvent.change(screen.getByLabelText("岗位描述（文字可选）"), { target: { value: "描述" } });
    fireEvent.click(screen.getByRole("button", { name: "保存岗位" }));
    expect(await screen.findByText("请求失败，请稍后重试")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "关闭错误提示" }));
    expect(screen.queryByText("请求失败，请稍后重试")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "保存岗位" }));
    expect(await screen.findByText("请求失败，请稍后重试")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "问题库" }));
    expect(screen.queryByText("请求失败，请稍后重试")).not.toBeInTheDocument();
  });
  it("新建面试可直接保存 JD 原图，不调用识别", async () => {
    window.history.replaceState(null, "", "/interview?view=projects");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:test"), revokeObjectURL: vi.fn() }));
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    mockApi.post.mockResolvedValue({ id: "new", company: "示例公司", position: "产品", job_description: "" });
    const baseGet = mockApi.get.getMockImplementation()!;
    mockApi.get.mockImplementation((path: string) => path.startsWith("/interview/resumes?") ? Promise.resolve([{ id: "r1", title: "产品简历", project_ids: [] }]) : baseGet(path));
    render(<InterviewPage />);
    fireEvent.click(await screen.findByRole("button", { name: "新建面试项目" }));
    fireEvent.change(screen.getByLabelText("公司"), { target: { value: "示例公司" } });
    fireEvent.change(screen.getByLabelText("岗位"), { target: { value: "产品" } });
    await screen.findByRole("option", { name: "产品简历" });
    fireEvent.change(screen.getByLabelText("关联简历（可选）"), { target: { value: "r1" } });
    const image = new File(["image"], "jd.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("上传 JD 图片"), { target: { files: [image] } });
    fireEvent.click(screen.getByRole("button", { name: "保存岗位" }));
    await waitFor(() => expect(mockApi.post).toHaveBeenCalled());
    const [path, form] = mockApi.post.mock.calls[0]!;
    expect(path).toBe("/interview/projects/with-images");
    expect((form as FormData).get("files")).toBe(image);
    expect((form as FormData).get("resume_id")).toBe("r1");
    expect((form as FormData).get("job_description")).toBe("");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await screen.findByText("项目已创建。")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "问题库" }));
    expect(screen.queryByText("项目已创建。")).not.toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
