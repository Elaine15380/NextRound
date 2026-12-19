import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { QuestionDocument } from "./question-document";

const markdown = vi.hoisted(() => vi.fn(({ children }: { children: string }) => <div>{children}</div>));
vi.mock("react-markdown", () => ({ default: markdown }));

it("无关状态变化时不重复解析回答，数据改变后仍更新", () => {
  const questions = [{ id: "q1", content: "问题", tags: [] }];
  const answers = [{ id: "a1", question_id: "q1", title: "基础版", content: "原回答", project_id: null }];
  const props = { questions, answers, projects: [], loading: false, error: false, onRetry: vi.fn(), onEdit: vi.fn() };
  const view = render(<QuestionDocument {...props} />);
  expect(screen.getByText("原回答")).toBeInTheDocument();
  expect(screen.getAllByText("基础版")).toHaveLength(1);
  const initial = markdown.mock.calls.length;
  view.rerender(<QuestionDocument {...props} />);
  expect(markdown).toHaveBeenCalledTimes(initial);
  view.rerender(<QuestionDocument {...props} answers={[{ ...answers[0]!, content: "新回答" }]} />);
  expect(screen.getByText("新回答")).toBeInTheDocument();
});

it("问题与回答的阅读视图使用统一的富文本格式样式", () => {
  render(<QuestionDocument questions={[{ id: "q1", content: "问题", tags: [] }]} answers={[{ id: "a1", question_id: "q1", title: "基础版", content: "回答", project_id: null }]} projects={[]} loading={false} error={false} onRetry={vi.fn()} onEdit={vi.fn()} />);
  expect(screen.getByText("问题").closest(".nextround-rich-text")).not.toBeNull();
  expect(screen.getByText("回答").closest(".nextround-rich-text")).not.toBeNull();
});

it("同一问题在不同标签下重复展示并同步收起，定位时立即展开指定位置", () => {
  const question = { id: "q1", content: "重复问题", tags: ["甲", "乙"] };
  const props = { questions: [question], occurrences: [{ question, tag: "甲" }, { question, tag: "乙" }],
    answers: [{ id: "a1", question_id: "q1", title: "基础版", content: "回答内容", project_id: null }],
    projects: [], loading: false, error: false, onRetry: vi.fn(), onEdit: vi.fn() };
  const scroll = vi.fn();
  const original = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = scroll;
  try {
    const view = render(<QuestionDocument {...props} />);
    expect(screen.getAllByText("回答内容")).toHaveLength(2);
    fireEvent.click(screen.getAllByRole("button", { name: "收起回答" })[0]!);
    expect(screen.queryByText("回答内容")).not.toBeInTheDocument();
    view.rerender(<QuestionDocument {...props} scrollTarget={{ id: "q1", tag: "乙" }} />);
    expect(screen.getAllByText("回答内容")).toHaveLength(2);
    expect(scroll).toHaveBeenCalledWith({ behavior: "instant", block: "start" });
    expect(scroll.mock.instances[0]).toBe(screen.getAllByRole("heading", { name: "重复问题" })[1]?.closest("article"));
  } finally { HTMLElement.prototype.scrollIntoView = original; }
});

it("多选回答版本在重复问题间同步，并在重新打开后保留选择；新版本默认展示", () => {
  localStorage.removeItem("nextround:question-hidden-answer-versions");
  const question = { id: "versions-q", content: "多版本问题", tags: ["甲", "乙"] };
  const answers = [
    { id: "versions-a", question_id: question.id, title: "基础版", content: "基础回答", project_id: null },
    { id: "versions-b", question_id: question.id, title: "岗位版", content: "岗位回答", project_id: null },
  ];
  const props = { questions: [question], occurrences: [{ question, tag: "甲" }, { question, tag: "乙" }], answers,
    projects: [], loading: false, error: false, onRetry: vi.fn(), onEdit: vi.fn() };
  const view = render(<QuestionDocument {...props} />);
  fireEvent.click(screen.getAllByRole("button", { name: "基础版" })[0]!);
  expect(screen.queryByText("基础回答")).not.toBeInTheDocument();
  expect(screen.getAllByText("岗位回答")).toHaveLength(2);
  view.unmount();
  const reopened = render(<QuestionDocument {...props} />);
  expect(screen.queryByText("基础回答")).not.toBeInTheDocument();
  fireEvent.click(screen.getAllByRole("button", { name: "岗位版" })[0]!);
  expect(screen.getAllByText("请选择要查看的版本。")).toHaveLength(2);
  reopened.rerender(<QuestionDocument {...props} answers={[...answers, { id: "versions-c", question_id: question.id, title: "新版", content: "新回答", project_id: null }]} />);
  expect(screen.getAllByText("新回答")).toHaveLength(2);
  localStorage.removeItem("nextround:question-hidden-answer-versions");
});
