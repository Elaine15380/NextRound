import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { parseQuestions, QuestionLibraryTools } from "./question-library-tools";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ apiClient: api }));
beforeEach(() => vi.clearAllMocks());

it("按 Markdown 问题标题保留对应回答", () => {
  expect(parseQuestions("# 面试题\n## 自我介绍\n第一段\n第二段\n## 项目经历\n我的回答")).toEqual([
    { content: "自我介绍", answer: "第一段\n第二段", tags: [] },
    { content: "项目经历", answer: "我的回答", tags: [] },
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
  expect(await screen.findByText("已保存 1 道问题。")).toBeInTheDocument();
});

it("导入前展示并允许修改识别的问答，确认后才保存", async () => {
  api.post.mockResolvedValue([]);
  render(<QuestionLibraryTools onChanged={vi.fn().mockResolvedValue(undefined)} />);
  fireEvent.click(screen.getByRole("button", { name: "导入问题" }));
  const file = new File([""], "questions.md", { type: "text/markdown" });
  Object.defineProperty(file, "text", { value: async () => "## 自我介绍\n原回答\n## 项目经验\n第二个回答" });
  fireEvent.change(screen.getByLabelText("选择文件"), { target: { files: [file] } });
  expect(await screen.findByLabelText("问题 1")).toHaveValue("自我介绍");
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.change(screen.getAllByLabelText("回答（可选）")[0]!, { target: { value: "修订后的回答" } });
  fireEvent.click(screen.getByRole("button", { name: "确认导入 2 道问题" }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith("/interview/questions/import", {
    source: "用户导入",
    questions: [
      { content: "自我介绍", answer: "修订后的回答", tags: [] },
      { content: "项目经验", answer: "第二个回答", tags: [] },
    ],
  }));
});
