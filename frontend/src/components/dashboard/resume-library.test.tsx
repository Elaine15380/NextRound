import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ResumeLibrary } from "./resume-library";

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ apiClient: api }));
const saved = { id: "resume-1", title: "产品版", content: "识别的简历内容", filename: "产品版.docx", project_id: null, created_at: "2026-01-01" };
beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation(async (path: string) => path.includes("/file") ? { filename: saved.filename, base64: btoa("file") } : [saved]);
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:resume"), revokeObjectURL: vi.fn() }));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("点击简历可预览并关联面试项目", async () => {
  api.put.mockResolvedValue({ ...saved, project_id: "p1" });
  render(<ResumeLibrary projects={[{ id: "p1", company: "示例公司", position: "产品" }]} />);
  fireEvent.click(await screen.findByRole("button", { name: /产品版/ }));
  expect(await screen.findByText("识别的简历内容")).toBeInTheDocument();
  expect(screen.queryByLabelText("识别内容（请核对）")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("关联面试项目"), { target: { value: "p1" } });
  await waitFor(() => expect(api.put).toHaveBeenCalledWith("/interview/resumes/resume-1", { title: "产品版", content: "识别的简历内容", project_id: "p1" }));
  expect(await screen.findByRole("button", { name: /产品版.*示例公司 · 产品/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "收起预览" }));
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


it("PDF 预览使用同源地址而不是受限的 blob iframe", async () => {
  const pdf = { ...saved, filename: "resume.pdf" };
  api.get.mockImplementation(async (path: string) => path.includes("/file") ? { filename: pdf.filename, base64: btoa("pdf") } : [pdf]);
  render(<ResumeLibrary projects={[]} />);
  fireEvent.click(await screen.findByRole("button", { name: /产品版/ }));
  expect(await screen.findByTitle("简历预览")).toHaveAttribute("src", "/api/interview/resumes/resume-1/preview");
});
