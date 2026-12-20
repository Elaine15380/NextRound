import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useState } from "react";
import type { Experience } from "./experience-picker";
import { ProjectMaterials } from "./project-materials";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ apiClient: api }));
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

function openUploadMenu() {
  fireEvent.keyDown(screen.getByRole("button", { name: "上传资料" }), { key: "Enter" });
}

it("腾讯文档需要先搜索和预览，确认后才导入本地资料", async () => {
  api.get.mockResolvedValue([]);
  api.post.mockImplementation(async (path: string) => {
    if (path.endsWith("/search")) return { documents: [{ id: "doc_1", title: "项目复盘", type: "doc" }], has_more: false, next_offset: 1 };
    if (path.endsWith("/read")) return { content: "项目内容", content_hash: "mock-hash" };
    if (path.endsWith("/import")) return { id: "local_1", title: "项目复盘", filename: "腾讯文档文字快照.md", project_ids: [], resume_ids: [] };
  });
  render(<ProjectMaterials projects={[]} />);
  openUploadMenu();
  fireEvent.click(screen.getByRole("menuitem", { name: "导入腾讯文档" }));
  fireEvent.change(screen.getByLabelText("搜索腾讯文档"), { target: { value: "项目" } });
  fireEvent.click(screen.getByRole("button", { name: "搜索" }));
  fireEvent.click(await screen.findByRole("button", { name: "预览" }));
  expect(await screen.findByText("项目内容")).toBeInTheDocument();
  expect(api.post).not.toHaveBeenCalledWith("/interview/tencent-docs/import", expect.anything());
  fireEvent.click(screen.getByRole("button", { name: "导入项目资料" }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith("/interview/tencent-docs/import", { file_id: "doc_1", title: "项目复盘", content_hash: "mock-hash" }));
  expect(screen.queryByText(/腾讯文档文字快照\.md/)).not.toBeInTheDocument();
  expect(screen.queryByText(/所有资料均可检索/)).not.toBeInTheDocument();
});

it("项目资料上传支持 CSV", () => {
  api.get.mockResolvedValue([]);
  render(<ProjectMaterials projects={[]} />);
  expect(screen.getByLabelText("上传本地资料")).toHaveAttribute("accept", expect.stringContaining(".csv"));
});

it("上传资料菜单包含本地、腾讯和飞书三个入口", () => {
  api.get.mockResolvedValue([]);
  render(<ProjectMaterials projects={[]} />);
  openUploadMenu();
  expect(screen.getByRole("menuitem", { name: "上传本地资料" })).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "导入腾讯文档" })).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "导入飞书文档" })).toBeInTheDocument();
});

it("飞书导入卡片始终位于现有资料下方，预览内容不限制高度", async () => {
  api.get.mockImplementation(async (path: string) => path === "/interview/materials" ? [{ id: "m1", title: "已有资料", filename: "a.md", resume_ids: [], project_ids: [] }] : []);
  api.post.mockImplementation(async (path: string) => path.endsWith("/search") ? { documents: [{ url: "https://example.feishu.cn/docx/Abc123", title: "飞书资料" }], next_page: "" } : { content: "预览正文", content_hash: "abc" });
  render(<ProjectMaterials projects={[]} />);
  const existing = await screen.findByRole("button", { name: "已有资料" });
  openUploadMenu();
  fireEvent.click(screen.getByRole("menuitem", { name: "导入飞书文档" }));
  const panel = screen.getByLabelText("飞书文档导入");
  expect(existing.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.change(screen.getByLabelText("搜索飞书文档"), { target: { value: "项目" } });
  fireEvent.click(screen.getByRole("button", { name: "搜索" }));
  fireEvent.click(await screen.findByRole("button", { name: "预览" }));
  expect(await screen.findByText("预览正文")).not.toHaveClass("max-h-64", "overflow-auto");
  expect(screen.getByLabelText("飞书文档导入")).toBe(panel);
});

it("项目资料上传失败时显示服务返回的具体原因", async () => {
  api.get.mockResolvedValue([]);
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({ ok: false, json: async () => ({ detail: "提取的文本超过 30000 字，请拆分后导入" }) } as Response);
  try {
    render(<ProjectMaterials projects={[]} />);
    fireEvent.change(screen.getByLabelText("上传本地资料"), { target: { files: [new File(["内容"], "资料.csv")] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("提取的文本超过 30000 字");
  } finally { fetchMock.mockRestore(); }
});

const experience = (id: string, name: string, materialIds: string[] = []): Experience => ({ id, name, description: "", resume_ids: [], material_ids: materialIds });

it("项目资料可筛选、多选项目经历并保存，不修改旧关联", async () => {
  api.get.mockResolvedValue([{ id: "m1", title: "项目资料", filename: "项目.md", resume_ids: ["legacy-r"], project_ids: ["legacy-p"] }]);
  api.put.mockResolvedValue({ experience_ids: ["e1", "e2"] });
  const refresh = vi.fn().mockResolvedValue(undefined);
  render(<ProjectMaterials projects={[]} experiences={[experience("e1", "项目甲", ["m1"]), experience("e2", "项目乙")]} onExperiencesChanged={refresh} />);
  fireEvent.click(await screen.findByRole("button", { name: "项目资料" }));
  expect(screen.getByRole("checkbox", { name: "项目甲" })).toBeChecked();
  fireEvent.change(screen.getByLabelText("搜索项目经历"), { target: { value: "乙" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "项目乙" }));
  fireEvent.click(screen.getByRole("button", { name: "保存关联" }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith("/interview/materials/m1/experiences", { experience_ids: ["e1", "e2"] }));
  expect(refresh).toHaveBeenCalled();
});

it("收起时自动保存项目关联，重新展开后保留", async () => {
  const stored = { id: "m1", title: "项目资料", filename: "项目.md", resume_ids: [], project_ids: [] };
  api.get.mockResolvedValue([stored]);
  let linked: string[] = [];
  api.put.mockImplementation(async (_path: string, payload: { experience_ids: string[] }) => { linked = payload.experience_ids; return payload; });
  function Harness() {
    const [items, setItems] = useState([experience("e1", "项目甲")]);
    return <ProjectMaterials projects={[]} experiences={items} onExperiencesChanged={async () => setItems([experience("e1", "项目甲", linked.length ? ["m1"] : [])])} />;
  }
  render(<Harness />);
  fireEvent.click(await screen.findByRole("button", { name: "项目资料" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "项目甲" }));
  fireEvent.click(screen.getByRole("button", { name: "项目资料" }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith("/interview/materials/m1/experiences", { experience_ids: ["e1"] }));
  await waitFor(() => expect(screen.queryByRole("checkbox", { name: "项目甲" })).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole("button", { name: "项目资料" }));
  expect(screen.getByRole("checkbox", { name: "项目甲" })).toBeChecked();
});

it("自动保存失败时保留编辑内容，不收起卡片", async () => {
  api.get.mockResolvedValue([{ id: "m1", title: "项目资料", filename: "项目.md", resume_ids: [], project_ids: [] }]);
  api.put.mockRejectedValue(new Error("save failed"));
  render(<ProjectMaterials projects={[]} experiences={[experience("e1", "项目甲")]} />);
  fireEvent.click(await screen.findByRole("button", { name: "项目资料" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "项目甲" }));
  fireEvent.click(screen.getByRole("button", { name: "项目资料" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("保存关联失败");
  expect(screen.getByRole("checkbox", { name: "项目甲" })).toBeChecked();
});

it("切换资料前保存当前项目关联", async () => {
  api.get.mockResolvedValue([{ id: "m1", title: "资料 A", filename: "a.md", resume_ids: [], project_ids: [] }, { id: "m2", title: "资料 B", filename: "b.md", resume_ids: [], project_ids: [] }]);
  api.put.mockResolvedValue({ experience_ids: ["e1"] });
  render(<ProjectMaterials projects={[]} experiences={[experience("e1", "项目甲")]} />);
  fireEvent.click(await screen.findByRole("button", { name: "资料 A" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "项目甲" }));
  fireEvent.click(screen.getByRole("button", { name: "资料 B" }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith("/interview/materials/m1/experiences", { experience_ids: ["e1"] }));
  expect(await screen.findByRole("heading", { name: "资料 B" })).toBeInTheDocument();
});

it("更新本地资料时保留项目经历关联", async () => {
  const old = { id: "m1", title: "旧资料", filename: "旧.md", resume_ids: [], project_ids: [] };
  const updated = { ...old, title: "新资料", filename: "新.md" };
  api.get.mockResolvedValue([old]);
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({ ok: true, json: async () => updated } as Response);
  try {
    render(<ProjectMaterials projects={[]} experiences={[experience("e1", "项目甲", ["m1"])]} />);
    fireEvent.click(await screen.findByRole("button", { name: "旧资料" }));
    fireEvent.change(screen.getByLabelText("选择更新文件"), { target: { files: [new File(["新内容"], "新.md")] } });
    expect(await screen.findByRole("status")).toHaveTextContent("资料已更新");
    expect(fetchMock).toHaveBeenCalledWith("/api/interview/materials/m1/file", expect.objectContaining({ method: "PUT" }));
    expect(screen.getByRole("checkbox", { name: "项目甲" })).toBeChecked();
  } finally { fetchMock.mockRestore(); }
});

it("更新文件前保存的新关联不会被旧页面状态覆盖", async () => {
  const old = { id: "m1", title: "资料", filename: "旧.md", resume_ids: [], project_ids: [] };
  api.get.mockResolvedValue([old]);
  api.put.mockResolvedValue({ experience_ids: ["e1"] });
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({ ok: true, json: async () => ({ ...old, filename: "新.md" }) } as Response);
  function Harness() {
    const [items, setItems] = useState([experience("e1", "项目甲")]);
    return <ProjectMaterials projects={[]} experiences={items} onExperiencesChanged={async () => setItems([experience("e1", "项目甲", ["m1"])])} />;
  }
  try {
    render(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: "资料" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "项目甲" }));
    fireEvent.change(screen.getByLabelText("选择更新文件"), { target: { files: [new File(["新内容"], "新.md")] } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "项目甲" })).toBeChecked());
    expect(screen.getByRole("button", { name: "保存关联" })).toBeDisabled();
  } finally { fetchMock.mockRestore(); }
});

it("已有云文档可重新读取，旧快照可重新选择来源", async () => {
  const old = { id: "m1", title: "旧快照", filename: "飞书文档文字快照.md", resume_ids: [], project_ids: [] };
  api.get.mockImplementation(async (path: string) => path === "/interview/materials" ? [old] : []);
  render(<ProjectMaterials projects={[]} />);
  fireEvent.click(await screen.findByRole("button", { name: "旧快照" }));
  fireEvent.click(screen.getByRole("button", { name: "更新资料" }));
  expect(await screen.findByText(/请选择对应的原文/)).toBeInTheDocument();
});

it("已绑定的云资料直接请求更新", async () => {
  const item = { id: "m1", title: "云资料", filename: "飞书文档文字快照.md", resume_ids: [], project_ids: [], source_type: "feishu", has_source: true };
  api.get.mockImplementation(async (path: string) => path === "/interview/materials" ? [item] : []);
  api.post.mockResolvedValue(item);
  render(<ProjectMaterials projects={[]} />);
  fireEvent.click(await screen.findByRole("button", { name: "云资料" }));
  fireEvent.click(screen.getByRole("button", { name: "更新资料" }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith("/interview/materials/m1/refresh", {}));
  expect(await screen.findByRole("status")).toHaveTextContent("资料已更新");
});
