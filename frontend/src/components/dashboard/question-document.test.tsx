import { render, screen } from "@testing-library/react";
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
