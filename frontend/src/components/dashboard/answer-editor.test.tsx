import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import AnswerEditor from "./answer-editor";

const handlers = vi.hoisted(() => ({ onChange: null as null | ((value: string, initial: boolean) => void), onError: null as null | (() => void), markdown: "" }));
vi.mock("@mdxeditor/editor", () => ({
  MDXEditor: (props: { markdown: string; onChange: (value: string, initial: boolean) => void; onError: () => void }) => {
    handlers.markdown = props.markdown; handlers.onChange = props.onChange; handlers.onError = props.onError;
    return <div contentEditable aria-label="回答逐字稿" suppressContentEditableWarning />;
  },
  headingsPlugin: () => ({}), listsPlugin: () => ({}), quotePlugin: () => ({}), linkPlugin: () => ({}), imagePlugin: () => ({}), tablePlugin: () => ({}), codeBlockPlugin: () => ({}), thematicBreakPlugin: () => ({}), toolbarPlugin: () => ({}),
  UndoRedo: () => null, BoldItalicUnderlineToggles: () => null, ListsToggle: () => null, BlockTypeSelect: () => null,
}));

it("初始格式调整不会改写原文，用户编辑才更新", () => {
  const onChange = vi.fn();
  render(<AnswerEditor value="**内容 **" onChange={onChange} />);
  expect(handlers.markdown).toBe("**内容** ");
  handlers.onChange?.("**内容**", true);
  expect(onChange).not.toHaveBeenCalled();
  handlers.onChange?.("**新内容**", false);
  expect(onChange).toHaveBeenCalledWith("**新内容**");
});

it("解析失败时保留原文并允许编辑", () => {
  const onChange = vi.fn();
  render(<AnswerEditor value="未识别的原文" onChange={onChange} />);
  fireEvent.click(screen.getByLabelText("回答逐字稿"));
  // Simulate a parser failure from the editor.
  act(() => handlers.onError?.());
  expect(screen.getByRole("status")).toHaveTextContent("已保留原文");
  fireEvent.change(screen.getByLabelText("回答逐字稿"), { target: { value: "修改后的原文" } });
  expect(onChange).toHaveBeenCalledWith("修改后的原文");
});
