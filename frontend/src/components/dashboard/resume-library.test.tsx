import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ResumeLibrary } from "./resume-library";

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ apiClient: api }));
const saved = { id: "resume-1", title: "产品版", content: "识别的简历内容", filename: "产品版.docx", project_id: null, project_ids: [], created_at: "2026-01-01" };
beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation(async (path: string) => path.includes("/file") ? { filename: saved.filename, base64: btoa("file") } : [saved]);
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:resume"), revokeObjectURL: vi.fn() }));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("简历可关联多个项目经历，保存时不改变已有面试关联", async () => {
  api.put.mockResolvedValue({ experience_ids: ["e1", "e2"] });
  const refresh = vi.fn().mockResolvedValue(undefined);
  render(<ResumeLibrary projects={[{ id: "p1", company: "公司一", position: "产品" }]} experiences={[
    { id: "e1", name: "项目甲", description: "", resume_ids: ["resume-1"], material_ids: [] },
    { id: "e2", name: "项目乙", description: "", resume_ids: ["another-resume"], material_ids: [] },
  ]} onExperiencesChanged={refresh} />);
  fireEvent.click(await screen.findByRole("button", { name: /产品版/ }));
  expect(screen.getByRole("link", { name: "查看简历" })).toHaveAttribute("target", "_blank");
  expect(screen.getByRole("checkbox", { name: "项目甲" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "项目乙" })).toBeEnabled();
  fireEvent.click(screen.getByRole("checkbox", { name: "全选项目经历" }));
  expect(screen.getByRole("checkbox", { name: "项目乙" })).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "保存关联" }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith("/interview/resumes/resume-1/experiences", { experience_ids: ["e1", "e2"] }));
  expect(refresh).toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "收起" }));
  expect(screen.queryByText("识别的简历内容")).not.toBeInTheDocument();
});

it("删除项目经历后，已展开的简历不会保留失效关联", async () => {
  const item = { id: "e1", name: "已删除项目", description: "", resume_ids: ["resume-1"], material_ids: [] };
  const view = render(<ResumeLibrary projects={[]} experiences={[item]} />);
  fireEvent.click(await screen.findByRole("button", { name: /产品版/ }));
  expect(screen.getByRole("checkbox", { name: "已删除项目" })).toBeChecked();
  view.rerender(<ResumeLibrary projects={[]} experiences={[]} />);
  await waitFor(() => expect(screen.queryByRole("checkbox", { name: "已删除项目" })).not.toBeInTheDocument());
  expect(screen.getByRole("button", { name: "保存关联" })).toBeDisabled();
});

it("上传简历后直接保存，不要求确认文字", async () => {
  api.get.mockImplementation(async (path: string) => path.includes("/file") ? { filename: saved.filename, base64: btoa("file") } : []);
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => saved });
  vi.stubGlobal("fetch", fetchMock);
  render(<ResumeLibrary projects={[]} />);
  const file = new File(["内容"], "产品版.docx");
  fireEvent.change(screen.getByLabelText("上传简历"), { target: { files: [file] } });
  expect(await screen.findByText(/简历已保存/)).toBeInTheDocument();
  const form = fetchMock.mock.calls[0]![1].body as FormData;
  expect(form.get("file")).toBe(file);
  expect(form.get("content")).toBeNull();
  expect(screen.queryByRole("button", { name: "保存简历版本" })).not.toBeInTheDocument();
});


it("PDF 预览在独立窗口使用同源地址", async () => {
  const pdf = { ...saved, filename: "resume.pdf" };
  api.get.mockImplementation(async (path: string) => path.includes("/file") ? { filename: pdf.filename, base64: btoa("pdf") } : [pdf]);
  render(<ResumeLibrary projects={[]} />);
  fireEvent.click(await screen.findByRole("button", { name: /产品版/ }));
  expect(screen.getByRole("link", { name: "查看简历" })).toHaveAttribute("href", "/api/interview/resumes/resume-1/preview");
  expect(screen.getByRole("link", { name: "查看简历" })).toHaveAttribute("target", "_blank");
  expect(screen.queryByTitle("简历预览")).not.toBeInTheDocument();
  expect(screen.queryByText("下载原文件")).not.toBeInTheDocument();
});
