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

