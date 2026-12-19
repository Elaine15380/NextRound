import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ANSWER_OPTIMIZATION_KEY } from "@/lib/answer-optimization-chat";
import ChatPage from "./page";

const stores = vi.hoisted(() => ({ reset: vi.fn(), clear: vi.fn() }));
vi.mock("@/stores", () => ({ useConversationStore: { getState: () => ({ reset: stores.reset }) }, useChatStore: { getState: () => ({ clearMessages: stores.clear }) } }));
vi.mock("@/components/chat", () => ({ ConversationSidebar: () => null, ChatContainer: ({ optimizationPrompt, optimizationProjectId, optimizationQuestion }: {
  optimizationPrompt?: string;
  optimizationProjectId?: string;
  optimizationQuestion?: string;
}) => <div data-project={optimizationProjectId} data-query={optimizationQuestion}>{optimizationPrompt}</div> }));

it("从回答优化进入时清空旧对话并带入当前问答", async () => {
  window.history.replaceState(null, "", "/chat?optimize_answer=1");
  sessionStorage.setItem(ANSWER_OPTIMIZATION_KEY, JSON.stringify({ question: "面试问题？", answer: "我的原回答", company: "", position: "", jobDescription: "" }));
  render(<ChatPage />);
  expect(await screen.findByText(/我的原回答/)).toHaveTextContent("面试问题？");
  expect(screen.getByText(/我的原回答/)).toHaveTextContent("请帮我优化下面的面试回答，并列出使用的资料名称。");
  expect(stores.reset).toHaveBeenCalled();
  expect(stores.clear).toHaveBeenCalled();
  sessionStorage.removeItem(ANSWER_OPTIMIZATION_KEY);
});

it("刷新后恢复已编辑的优化草稿", async () => {
  window.history.replaceState(null, "", "/chat?optimize_answer=1");
  sessionStorage.setItem(ANSWER_OPTIMIZATION_KEY, JSON.stringify({ question: "面试问题？", answer: "我的原回答", pendingPrompt: "请侧重设计原因" }));
  render(<ChatPage />);
  expect(await screen.findByText("请侧重设计原因")).toBeInTheDocument();
  sessionStorage.removeItem(ANSWER_OPTIMIZATION_KEY);
});

it("把岗位和检索问题交给后端，避免把旧 JD 写入用户消息", async () => {
  window.history.replaceState(null, "", "/chat?optimize_answer=1");
  sessionStorage.setItem(ANSWER_OPTIMIZATION_KEY, JSON.stringify({ question: "面试问题？", answer: "我的原回答", projectId: "project-1", company: "", position: "", jobDescription: "旧的岗位要求" }));
  render(<ChatPage />);
  const prompt = await screen.findByText(/我的原回答/);
  expect(prompt).toHaveAttribute("data-project", "project-1");
  expect(prompt).toHaveAttribute("data-query", "面试问题？");
  expect(prompt).not.toHaveTextContent("旧的岗位要求");
  sessionStorage.removeItem(ANSWER_OPTIMIZATION_KEY);
});
