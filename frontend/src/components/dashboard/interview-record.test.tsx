import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { InterviewRecord } from "./interview-record";
import type { RoundSession } from "./round-transcript";

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ apiClient: api }));
const initial = { revision: 0, result: "", timeline: [], rounds: [] };
const sessions: never[] = [];
beforeEach(() => { vi.clearAllMocks(); api.get.mockResolvedValue(initial); });

it("保存时间线和每轮总结", async () => {
  api.put.mockImplementation(async (_path: string, data: Record<string, unknown>) => ({ ...data, revision: 1 }));
  render(<InterviewRecord projectId="p1" sessions={sessions} onOpenReview={vi.fn()} onDirtyChange={vi.fn()} />);
  await screen.findByRole("heading", { name: "最终结果" });
  fireEvent.change(screen.getByLabelText("最终结果"), { target: { value: "进行中" } });
  fireEvent.click(screen.getByRole("button", { name: "添加事件" }));
  fireEvent.change(screen.getByLabelText("事件"), { target: { value: "收到邀约" } });
  fireEvent.click(screen.getByRole("button", { name: "添加轮次" }));
  fireEvent.change(screen.getByLabelText("本轮总结"), { target: { value: "突出成果" } });
  fireEvent.click(screen.getAllByRole("button", { name: "保存" })[0]!);
  await waitFor(() => expect(api.put).toHaveBeenCalledWith("/interview/projects/p1/record", expect.objectContaining({ expected_revision: 0, result: "进行中", timeline: [expect.objectContaining({ event: "收到邀约" })], rounds: [expect.objectContaining({ name: "一面", questions: "", summary: "突出成果", session_id: null })] })));
  expect(await screen.findByText("面试记录已保存。")).toBeInTheDocument();
});

it("保存冲突时保留当前输入以便用户处理", async () => {
  api.put.mockRejectedValue(new Error("面试记录已在其他页面更改，请复制当前内容后刷新。"));
  render(<InterviewRecord projectId="p1" sessions={[]} onOpenReview={vi.fn()} onDirtyChange={vi.fn()} />);
  await screen.findByRole("heading", { name: "最终结果" });
  fireEvent.change(screen.getByLabelText("最终结果"), { target: { value: "待反馈" } });
  fireEvent.click(screen.getAllByRole("button", { name: "保存" })[0]!);
  expect(await screen.findByRole("alert")).toHaveTextContent("其他页面更改");
  expect(screen.getByLabelText("最终结果")).toHaveValue("待反馈");
});

it("确认问答后可保存轮次并进入对应的复盘对话", async () => {
  const review = vi.fn();
  const pair = { question: "项目难点？", answer: "时间紧张", source_excerpt: "原文", uncertainty: "" };
  const round = { id: "round-1", name: "一面", date: null, result: "", questions: "", summary: "", session_id: "session-1" };
  api.get.mockResolvedValue({ ...initial, rounds: [round] });
  api.put.mockImplementation(async (_path: string, data: Record<string, unknown>) => ({ ...data, revision: 1 }));
  render(<InterviewRecord mode="rounds" projectId="p1" sessions={[{ id: "session-1", title: "一面", revision: 1, draft_pairs: null, confirmed_pairs: [pair] }]} onOpenReview={review} onDirtyChange={() => {}} />);
  const button = await screen.findByRole("button", { name: "开始本轮复盘" });
  fireEvent.change(screen.getByLabelText("本轮总结"), { target: { value: "待保存总结" } });
  fireEvent.click(button);
  await waitFor(() => expect(review).toHaveBeenCalledWith("session-1"));
  expect(api.put).toHaveBeenCalledWith("/interview/projects/p1/record", expect.objectContaining({ rounds: [expect.objectContaining({ summary: "待保存总结" })] }));
});

it("新轮次无需手动保存或查看转写原文即可整理并确认问题", async () => {
  let record: { revision: number; result: string; timeline: unknown[]; rounds: Record<string, unknown>[] } = { ...initial, rounds: [] };
  const transcript = { id: "session-1", title: "一面复盘", revision: 0, draft_pairs: null, confirmed_pairs: null };
  const pair = { question: "项目难点？", answer: "时间紧张", source_excerpt: "原文", uncertainty: "" };
  api.get.mockImplementation(async () => record);
  api.put.mockImplementation(async (path: string, body: Record<string, unknown>) => {
    if (path.endsWith("/record")) { record = { ...record, ...body, revision: record.revision + 1 } as typeof record; return record; }
    return { ...transcript, revision: 2, confirmed_pairs: body.pairs, draft_pending: false };
  });
  api.post.mockImplementation(async (path: string) => {
    if (path.endsWith("parse-document")) return { text: "转写原文" };
    if (path === "/interview/sessions") { record = { ...record, revision: record.revision + 1, rounds: record.rounds.map((round) => ({ ...round, session_id: transcript.id })) }; return transcript; }
    if (path.endsWith("/extract")) return { ...transcript, revision: 1, draft_pairs: [pair], draft_pending: true };
    throw new Error("unexpected");
  });
  function Wrapper() {
    const [items, setItems] = useState<RoundSession[]>([]);
    return <InterviewRecord mode="rounds" projectId="p1" sessions={items} onOpenReview={() => {}} onDirtyChange={() => {}} onSessionChange={(session) => setItems((existing) => [session, ...existing.filter((item) => item.id !== session.id)])} />;
  }
  render(<Wrapper />);
  fireEvent.click(await screen.findByRole("button", { name: "添加轮次" }));
  fireEvent.change(screen.getByLabelText("上传面试文字文件"), { target: { files: [new File(["word"], "一面.docx")] } });
  fireEvent.click(screen.getByRole("button", { name: "整理问答" }));
  expect(await screen.findByLabelText("问题 1")).toHaveValue("项目难点？");
  expect(screen.queryByText("转写原文")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("问题 1"), { target: { value: "项目最大的难点？" } });
  fireEvent.click(screen.getByRole("button", { name: "确认问题清单" }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith("/interview/sessions/session-1/confirmed-pairs", expect.objectContaining({ expected_revision: 1, pairs: [expect.objectContaining({ question: "项目最大的难点？" })] })));
});

it("记录页仅展示最终结果和时间线，并保留保存按钮", async () => {
  render(<InterviewRecord mode="record" projectId="p1" sessions={[]} onOpenReview={vi.fn()} onDirtyChange={vi.fn()} />);
  expect(await screen.findByRole("heading", { name: "最终结果" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "时间线" })).toBeInTheDocument();
  expect(screen.queryByText("面试记录与总结")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("最终结果"), { target: { value: "待反馈" } });
  expect(screen.getByRole("button", { name: "保存" })).toBeEnabled();
});

it("时间线保存后收起编辑卡片，并可重新编辑已保存事件", async () => {
  api.put.mockImplementation(async (_path: string, data: Record<string, unknown>) => ({ ...data, revision: 1 }));
  render(<InterviewRecord mode="record" projectId="p1" sessions={[]} onOpenReview={vi.fn()} onDirtyChange={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "添加事件" }));
  fireEvent.change(screen.getByLabelText("事件"), { target: { value: "收到面试邀约" } });
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() => expect(screen.queryByLabelText("事件")).not.toBeInTheDocument());
  expect(screen.getByLabelText("面试时间线")).toHaveTextContent("收到面试邀约");
  fireEvent.click(screen.getByRole("button", { name: "编辑时间线事件：收到面试邀约" }));
  expect(screen.getByLabelText("事件")).toHaveValue("收到面试邀约");
});
