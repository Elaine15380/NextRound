import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { parseQuestions, QuestionLibraryTools } from "./question-library-tools";

vi.mock("next/dynamic", () => ({ default: () => function Editor({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) { return <textarea aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} />; } }));

it("识别英文 Question 和 Answer 标签", () => {
  expect(parseQuestions("Question: Tell me about yourself\nAnswer: I build products."))
    .toEqual([{ content: "Tell me about yourself", answer: "I build products.", tags: [] }]);
});

it("语言切换时保护未保存的问题表单", () => {
  render(<QuestionLibraryTools onChanged={vi.fn().mockResolvedValue(undefined)} />);
  fireEvent.click(screen.getByRole("button", { name: "新建问题" }));
  fireEvent.change(screen.getByLabelText("问题"), { target: { value: "未保存的问题" } });
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  expect(window.dispatchEvent(new Event("nextround:language-change", { cancelable: true }))).toBe(false);
  expect(screen.getByLabelText("问题")).toHaveValue("未保存的问题");
  confirm.mockRestore();
});

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ apiClient: api }));
beforeEach(() => vi.clearAllMocks());

it("按 Markdown 问题标题保留对应回答", () => {
  expect(parseQuestions("# 面试题\n## 自我介绍\n第一段\n第二段\n## 项目经历\n我的回答")).toEqual([
    { content: "自我介绍", answer: "第一段\n第二段", tags: ["面试题"] },
    { content: "项目经历", answer: "我的回答", tags: ["面试题"] },
  ]);
  expect(parseQuestions("1. 自我介绍\n2、为什么转行？").map((q) => q.content)).toEqual(["自我介绍", "为什么转行？"]);
  expect(parseQuestions("问题：介绍项目\n回答：第一行\n第二行")).toEqual([{ content: "介绍项目", answer: "第一行\n第二行", tags: [] }]);
});

it("不关联岗位即可创建问题和多标签", async () => {
  api.post.mockResolvedValue([]);
  const onChanged = vi.fn().mockResolvedValue(undefined);
  render(<QuestionLibraryTools onChanged={onChanged} />);
  fireEvent.click(screen.getByRole("button", { name: "新建问题" }));
  fireEvent.change(screen.getByLabelText("问题"), { target: { value: "介绍项目" } });
  fireEvent.change(screen.getByLabelText("回答（可选）"), { target: { value: "参与产品设计" } });
  fireEvent.change(screen.getByLabelText("标签（多个标签用逗号分隔）"), { target: { value: "产品, #项目" } });
  fireEvent.click(screen.getByRole("button", { name: "保存问题" }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith("/interview/questions/import", { source: "用户添加", questions: [{ content: "介绍项目", answer: "参与产品设计", tags: ["产品", "项目"] }] }));
  expect(screen.queryByText("已保存 1 道问题。")).not.toBeInTheDocument();
});

it("导入前展示并允许修改识别的问答，确认后才保存", async () => {
  api.post.mockResolvedValue([]);
  render(<QuestionLibraryTools onChanged={vi.fn().mockResolvedValue(undefined)} />);
  fireEvent.click(screen.getByRole("button", { name: "导入问题" }));
  const file = new File([""], "questions.md", { type: "text/markdown" });
  Object.defineProperty(file, "text", { value: async () => "## 自我介绍\n原回答\n## 项目经验\n第二个回答" });
  fireEvent.change(screen.getByLabelText("选择文件"), { target: { files: [file] } });
  expect(await screen.findByText("自我介绍")).toBeInTheDocument();
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getAllByRole("button", { name: "编辑" })[1]!);
  fireEvent.change(screen.getByLabelText("回答（可选）"), { target: { value: "修订后的回答" } });
  fireEvent.click(screen.getByRole("button", { name: "确认导入 2 道问题" }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith("/interview/questions/import", {
    source: "用户导入",
    questions: [
      { content: "自我介绍", answer: "修订后的回答", tags: [] },
      { content: "项目经验", answer: "第二个回答", tags: [] },
    ],
  }));
});

it("新建和导入标签支持模糊选择，工具栏不固定", async () => {
  render(<QuestionLibraryTools availableTags={["项目类问题/流量治理", "自我介绍"]} onChanged={vi.fn().mockResolvedValue(undefined)} />);
  const create = screen.getByRole("button", { name: "新建问题" });
  expect(create.parentElement?.className).not.toContain("sticky");
  fireEvent.click(create);
  const input = screen.getByLabelText("标签（多个标签用逗号分隔）");
  fireEvent.change(input, { target: { value: "流量" } });
  fireEvent.click(screen.getByRole("option", { name: "#项目类问题/流量治理" }));
  expect(input).toHaveValue("项目类问题/流量治理, ");
  fireEvent.click(screen.getByRole("button", { name: "导入问题" }));
  const commonTags = screen.getByLabelText("额外添加到所有问题的标签（可选，逗号分隔）");
  fireEvent.change(commonTags, { target: { value: "自我" } });
  fireEvent.click(screen.getByRole("option", { name: "#自我介绍" }));
  expect(commonTags).toHaveValue("自我介绍, ");
});


it("按文档层级识别问题并保留每题的父级路径标签", () => {
  const text = "# 自我介绍\n这里是回答\n# 项目类问题\n## 美团医药流量治理\n### 项目介绍\n第一段\n\n第二段\n### 难点是什么？\n具体回答\n## 另一个项目\n### 项目介绍\n其他回答\n# 模拟面试问题list\n1. 第一题？\n2. 第二题？\n## 专题\n### 专题问题\n答案";
  expect(parseQuestions(text)).toEqual([
    { content: "自我介绍", answer: "这里是回答", tags: ["自我介绍"] },
    { content: "项目介绍", answer: "第一段\n\n第二段", tags: ["项目类问题/美团医药流量治理"] },
    { content: "难点是什么？", answer: "具体回答", tags: ["项目类问题/美团医药流量治理"] },
    { content: "项目介绍", answer: "其他回答", tags: ["项目类问题/另一个项目"] },
    { content: "第一题？", answer: "", tags: ["模拟面试问题list"] },
    { content: "第二题？", answer: "", tags: ["模拟面试问题list"] },
    { content: "专题问题", answer: "答案", tags: ["模拟面试问题list/专题"] },
  ]);
});

it("确认导入时保留每题识别的标签并合并公共标签", async () => {
  api.post.mockResolvedValue([]);
  render(<QuestionLibraryTools onChanged={vi.fn().mockResolvedValue(undefined)} />);
  fireEvent.click(screen.getByRole("button", { name: "导入问题" }));
  const file = new File([""], "questions.md", { type: "text/markdown" });
  Object.defineProperty(file, "text", { value: async () => "# 项目类问题\n## 美团医药流量治理\n### 项目介绍\n回答" });
  fireEvent.change(screen.getByLabelText("选择文件"), { target: { files: [file] } });
  expect(await screen.findByLabelText("问题 1 标签（逗号分隔）")).toHaveValue("项目类问题/美团医药流量治理");
  fireEvent.change(screen.getByLabelText("额外添加到所有问题的标签（可选，逗号分隔）"), { target: { value: "已整理" } });
  fireEvent.click(screen.getByRole("button", { name: "确认导入 1 道问题" }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith("/interview/questions/import", { source: "用户导入", questions: [{ content: "项目介绍", answer: "回答", tags: ["项目类问题/美团医药流量治理", "已整理"] }] }));
});
