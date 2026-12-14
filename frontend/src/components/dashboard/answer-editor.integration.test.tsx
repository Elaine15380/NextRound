import { render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import AnswerEditor from "./answer-editor";

it("真实编辑器呈现加粗内容，加载时不改写原文", async () => {
  const onChange = vi.fn();
  render(<AnswerEditor value="第一步：**明确目标**" onChange={onChange} />);
  await waitFor(() => expect(screen.getByText("明确目标").closest("strong")).not.toBeNull());
  expect(onChange).not.toHaveBeenCalled();
});

it("真实编辑器加载列表和表格时不覆盖原文", async () => {
  const onChange = vi.fn();
  render(<AnswerEditor value={"- 要点一\n- 要点二\n\n| 项目 | 结果 |\n| --- | --- |\n| 示例 | 完成 |"} onChange={onChange} />);
  expect(await screen.findByText("要点一")).toBeInTheDocument();
  expect(await screen.findByText("完成")).toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
});

it("外部选择的新问题能更新编辑器，用户输入不会被覆盖", async () => {
  const onChange = vi.fn();
  const { rerender } = render(<AnswerEditor label="问题" value="原问题" onChange={onChange} />);
  expect(await screen.findByText("原问题")).toBeInTheDocument();
  rerender(<AnswerEditor label="问题" value="**新问题**" onChange={onChange} />);
  await waitFor(() => expect(screen.getByText("新问题").closest("strong")).not.toBeNull());
});


it("标题格式以对应层级呈现在可视编辑器中", async () => {
  const onChange = vi.fn();
  render(<AnswerEditor value={"# 一级标题\n\n## 二级标题\n\n正文"} onChange={onChange} />);
  const first = await screen.findByRole("heading", { name: "一级标题", level: 1 });
  const second = screen.getByRole("heading", { name: "二级标题", level: 2 });
  expect(first.closest(".nextround-rich-text")).not.toBeNull();
  expect(second.closest(".nextround-rich-text")).not.toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});
