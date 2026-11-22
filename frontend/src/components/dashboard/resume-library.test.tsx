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

it("可多选或全选岗位，其他简历占用的岗位不可选", async () => {
  const other = { ...saved, id: "resume-2", title: "另一份", project_ids: ["p3"], project_id: "p3" };
  api.get.mockImplementation(async (path: string) => path.includes("/file") ? { filename: saved.filename, base64: btoa("file") } : [saved, other]);
  api.put.mockResolvedValue({ ...saved, project_ids: ["p1", "p2"], project_id: "p1" });
  render(<ResumeLibrary projects={[{ id: "p1", company: "公司一", position: "产品" }, { id: "p2", company: "公司二", position: "运营" }, { id: "p3", company: "公司三", position: "设计" }]} />);
  fireEvent.click(await screen.findByRole("button", { name: /产品版/ }));
  expect(screen.getByRole("link", { name: "查看简历" })).toHaveAttribute("target", "_blank");
  expect(screen.queryByText("识别的简历内容")).not.toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: /公司三/ })).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: "全选可用岗位" }));
  expect(screen.getByRole("checkbox", { name: /公司一/ })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: /公司二/ })).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "保存关联" }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith("/interview/resumes/resume-1", { title: "产品版", content: "识别的简历内容", project_ids: ["p1", "p2"] }));
  expect(await screen.findByRole("button", { name: /产品版.*已关联 2 个岗位/ })).toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: /公司一/ })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "收起" }));
  expect(screen.queryByText("识别的简历内容")).not.toBeInTheDocument();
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
