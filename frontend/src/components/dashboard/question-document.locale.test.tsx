import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { expect, it, vi } from "vitest";
import { QuestionDocument } from "./question-document";

vi.unmock("@/lib/ui-language");

it("显示英文界面并保留用户输入的中文问题和回答", () => {
  render(<NextIntlClientProvider locale="en" messages={{}}><QuestionDocument
    questions={[{ id: "q", content: "我的项目经历", tags: ["项目"] }]}
    answers={[{ id: "a", question_id: "q", title: "基础版", content: "我的真实回答", project_id: null }]}
    projects={[]} loading={false} error={false} onRetry={() => {}} onEdit={() => {}}
  /></NextIntlClientProvider>);
  expect(screen.getByRole("button", { name: "Edit question" })).toBeInTheDocument();
  expect(screen.getByText("Base version")).toBeInTheDocument();
  expect(screen.getByText("我的项目经历")).toBeInTheDocument();
  expect(screen.getByText("我的真实回答")).toBeInTheDocument();
});
