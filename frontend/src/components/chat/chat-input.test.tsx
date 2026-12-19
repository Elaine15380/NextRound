import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ChatInput } from "./chat-input";

vi.mock("@/lib/ui-language", () => ({ useLanguage: () => (zh: string) => zh }));

it("预填内容可编辑，只有主动发送时才调用发送函数", () => {
  const onSend = vi.fn();
  const onDraftChange = vi.fn();
  render(<ChatInput initialMessage="原始要求" onDraftChange={onDraftChange} onSend={onSend} />);
  const input = screen.getByPlaceholderText("输入消息…");
  expect(input).toHaveValue("原始要求");
  expect(onSend).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "修改后的要求" } });
  expect(onDraftChange).toHaveBeenCalledWith("修改后的要求");
  expect(onSend).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "发送消息" }));
  expect(onSend).toHaveBeenCalledWith("修改后的要求", undefined, undefined);
});
