import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { RoundTranscript, type RoundSession } from "./round-transcript";

const api = vi.hoisted(() => ({ post: vi.fn(), put: vi.fn(), get: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ apiClient: api }));
const pair = { question: "请介绍项目？", answer: "参与了调研", source_excerpt: "原文", uncertainty: "" };
const initial = { id: "session-1", title: "一面复盘", revision: 0, draft_pairs: null, confirmed_pairs: null };

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ revision: -1, matches: [] });
});
function Harness({ existing }: { existing?: RoundSession }) {
  const [session, setSession] = useState<RoundSession | undefined>(existing);
  return <RoundTranscript projectId="project-1" roundId="round-1" roundName="一面" session={session} ensureSaved={async () => true} onLinked={async () => {}} onSessionChange={setSession} onPendingChange={() => {}} onWorkingChange={() => {}} />;
}

it("上传 Word 后直接整理，用户可修改并确认问题清单", async () => {
  api.post.mockImplementation(async (path: string) => {
    if (path.endsWith("parse-document")) return { text: "转写原文" };
    if (path === "/interview/sessions") return initial;
    if (path.endsWith("/extract")) return { ...initial, revision: 1, draft_pairs: [pair] };
    throw new Error("unexpected request");
  });
  api.put.mockImplementation(async (_path: string, body: { pairs: typeof pair[] }) => ({ ...initial, revision: 2, confirmed_pairs: body.pairs }));
  render(<Harness />);
  const file = new File(["word"], "面试.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  fireEvent.change(screen.getByLabelText("上传面试文字文件"), { target: { files: [file] } });
  expect(screen.queryByText("转写原文")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "整理问答" }));
  const question = await screen.findByLabelText("问题 1");
  expect(question).toHaveValue("请介绍项目？");
  expect(api.post).toHaveBeenCalledWith("/interview/sessions", expect.objectContaining({ round_id: "round-1", raw_transcript: "转写原文" }));
  fireEvent.change(question, { target: { value: "介绍一下项目难点？" } });
  fireEvent.change(screen.getByLabelText("回答 1"), { target: { value: "参与了需求调研" } });
  fireEvent.click(screen.getByRole("button", { name: "确认问题清单" }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith("/interview/sessions/session-1/confirmed-pairs", expect.objectContaining({ expected_revision: 1, pairs: [expect.objectContaining({ question: "介绍一下项目难点？", answer: "参与了需求调研" })] })));
  expect(await screen.findByRole("button", { name: "已确认" })).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent("问答已确认并保存");
  fireEvent.change(screen.getByLabelText("回答 1"), { target: { value: "补充后的回答" } });
  expect(screen.getByRole("button", { name: "保存修改" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "收起问答清单" }));
  expect(screen.getByLabelText("回答 1")).not.toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "展开问答清单" }));
  expect(screen.getByLabelText("回答 1")).toHaveValue("补充后的回答");
  expect(screen.getByRole("button", { name: "保存修改" })).toBeEnabled();
});

it("整理失败后保留已保存的转写记录，可以重试", async () => {
  api.post.mockImplementation(async (path: string) => {
    if (path.endsWith("parse-document")) return { text: "转写原文" };
    if (path === "/interview/sessions") return initial;
    if (path.endsWith("/extract")) throw new Error("模型暂不可用");
  });
  render(<Harness />);
  fireEvent.change(screen.getByLabelText("上传面试文字文件"), { target: { files: [new File(["text"], "面试.txt", { type: "text/plain" })] } });
  fireEvent.click(screen.getByRole("button", { name: "整理问答" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("模型暂不可用");
  expect(screen.getByRole("button", { name: "重新整理问答" })).toBeEnabled();
});

it("重新打开时优先显示待确认的草稿，已确认内容仍保留在记录中", () => {
  const saved = { ...initial, revision: 3, confirmed_pairs: [pair], draft_pairs: [{ ...pair, question: "新识别的问题" }], draft_pending: true };
  render(<RoundTranscript projectId="project-1" roundId="round-1" roundName="一面" session={saved} ensureSaved={async () => true} onLinked={async () => {}} onSessionChange={() => {}} onPendingChange={() => {}} onWorkingChange={() => {}} />);
  expect(screen.getByLabelText("问题 1")).toHaveValue("新识别的问题");
  expect(saved.confirmed_pairs[0]?.question).toBe("请介绍项目？");
});


it("用户确认后才建立关联，重新打开仍能查看并取消", async () => {
  let saved = { ...initial, confirmed_pairs: [pair], revision: 2 };
  let linked = false;
  api.get.mockImplementation(async () => ({
    revision: saved.revision,
    matches: [{ pair_index: 0, question_id: "question-1", question: "请介绍你负责的项目", linked }],
  }));
  api.put.mockImplementation(async (_path, payload) => {
    linked = Boolean(payload.question_id);
    saved = { ...saved, revision: saved.revision + 1 };
    return saved;
  });
  const { unmount } = render(<Harness existing={saved} />);
  const confirm = await screen.findByRole("button", { name: "确认关联" });
  expect(api.put).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  expect(await screen.findByText("已关联")).toBeInTheDocument();
  expect(api.put).toHaveBeenCalledWith("/interview/sessions/session-1/question-links", {
    pair_index: 0, question_id: "question-1", expected_revision: 2,
  });

  unmount();
  render(<Harness existing={saved} />);
  expect(await screen.findByRole("link", { name: "请介绍你负责的项目" })).toHaveAttribute(
    "href", "?view=questions&read_question=question-1",
  );
  fireEvent.click(screen.getByRole("button", { name: "取消关联" }));
  expect(await screen.findByRole("button", { name: "确认关联" })).toBeInTheDocument();
  expect(api.put).toHaveBeenLastCalledWith("/interview/sessions/session-1/question-links", {
    pair_index: 0, question_id: null, expected_revision: 3,
  });
});
