import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ExperienceWorkspace } from "./experience-workspace";

type Item = { id: string; name: string; description: string; resume_ids: string[]; material_ids: string[]; resumes: { id: string; title: string }[]; materials: { id: string; title: string }[] };
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
const translate = vi.hoisted(() => (chinese: string) => chinese);
vi.mock("@/lib/api-client", () => ({ apiClient: api }));
vi.mock("@/lib/ui-language", () => ({ useLanguage: () => translate }));

let items: Item[];
let resumes: { id: string; title: string }[];
let materials: { id: string; title: string }[];
beforeEach(() => {
  vi.resetAllMocks();
  items = [{ id: "e1", name: "原项目", description: "", resume_ids: ["r1"], material_ids: ["m1"], resumes: [{ id: "r1", title: "简历 A" }], materials: [{ id: "m1", title: "资料 A" }] }];
  resumes = [{ id: "r1", title: "简历 A" }, { id: "r2", title: "简历 B" }];
  materials = [{ id: "m1", title: "资料 A" }, { id: "m2", title: "资料 B" }];
  api.get.mockImplementation(async (path: string) => path === "/interview/experiences" ? items : path.startsWith("/interview/resumes?") ? resumes : materials);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("先点击新建，再填写名称并直接关联简历和资料", async () => {
  api.post.mockImplementation(async (_path: string, body: { name: string; resume_ids: string[]; material_ids: string[] }) => {
    items = [...items, { id: "e2", name: body.name, description: "", resume_ids: body.resume_ids, material_ids: body.material_ids, resumes: resumes.filter((r) => body.resume_ids.includes(r.id)), materials: materials.filter((m) => body.material_ids.includes(m.id)) }];
  });
  render(<ExperienceWorkspace projects={[]} />);
  expect(await screen.findByText("原项目")).toBeInTheDocument();
  expect(screen.queryByLabelText("项目经历名称")).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: "新建经历" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "新建经历" }));
  fireEvent.change(screen.getByLabelText("项目经历名称"), { target: { value: "新项目" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "简历 B" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "资料 A" }));
  fireEvent.click(screen.getByRole("button", { name: "创建项目经历" }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith("/interview/experiences", { name: "新项目", description: "", resume_ids: ["r2"], material_ids: ["m1"] }));
  expect(await screen.findByText("新项目")).toBeInTheDocument();
  expect(screen.queryByLabelText("项目经历名称")).not.toBeInTheDocument();
});

it("已有项目可直接选择、保存和重新打开关联", async () => {
  api.put.mockImplementation(async (path: string, body: { resume_ids: string[]; material_ids: string[] }) => {
    if (path.endsWith("/links")) items = items.map((item) => ({ ...item, resume_ids: body.resume_ids, material_ids: body.material_ids, resumes: resumes.filter((r) => body.resume_ids.includes(r.id)), materials: materials.filter((m) => body.material_ids.includes(m.id)) }));
  });
  render(<ExperienceWorkspace projects={[]} />);
  expect(await screen.findByText("原项目")).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: "原项目" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "原项目" }));
  const panel = screen.getByLabelText("管理原项目的关联");
  expect(within(panel).getByRole("checkbox", { name: "简历 A" })).toBeChecked();
  expect(within(panel).getByRole("checkbox", { name: "资料 A" })).toBeChecked();
  fireEvent.click(within(panel).getByRole("checkbox", { name: "简历 B" }));
  fireEvent.click(within(panel).getByRole("checkbox", { name: "资料 A" }));
  fireEvent.click(within(panel).getByRole("checkbox", { name: "资料 B" }));
  fireEvent.click(within(panel).getByRole("button", { name: "保存关联" }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith("/interview/experiences/e1/links", { resume_ids: ["r1", "r2"], material_ids: ["m2"], expected_resume_ids: ["r1"], expected_material_ids: ["m1"] }));
  await waitFor(() => expect(screen.queryByLabelText("管理原项目的关联")).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole("button", { name: "原项目" }));
  expect(screen.getByRole("checkbox", { name: "简历 B" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "资料 B" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "资料 A" })).not.toBeChecked();
});

it("关联保存失败时保留勾选，不自动收起", async () => {
  api.put.mockRejectedValue(new Error("关联已发生变化，请收起并重新打开后再修改。"));
  render(<ExperienceWorkspace projects={[]} />);
  await screen.findByText("原项目");
  await waitFor(() => expect(screen.getByRole("button", { name: "原项目" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "原项目" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "资料 B" }));
  fireEvent.click(screen.getByRole("button", { name: "保存关联" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("关联已发生变化");
  expect(screen.getByRole("checkbox", { name: "资料 B" })).toBeChecked();
});

it("再次点击项目卡片收起关联，并保护未保存的修改", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<ExperienceWorkspace projects={[]} />);
  const card = await screen.findByRole("button", { name: "原项目" });
  await waitFor(() => expect(card).toBeEnabled());
  fireEvent.click(card);
  const panel = screen.getByLabelText("管理原项目的关联");
  expect(within(panel).getByRole("heading").parentElement).toContainElement(within(panel).getByRole("button", { name: "收起" }));
  fireEvent.click(within(panel).getByRole("checkbox", { name: "资料 B" }));
  fireEvent.click(card);
  expect(confirm).toHaveBeenCalled();
  expect(screen.getByLabelText("管理原项目的关联")).toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: "资料 B" })).toBeChecked();
  confirm.mockReturnValue(true);
  fireEvent.click(card);
  expect(screen.queryByLabelText("管理原项目的关联")).not.toBeInTheDocument();
  fireEvent.click(card);
  expect(screen.getByRole("checkbox", { name: "资料 B" })).not.toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "收起" }));
  expect(screen.queryByLabelText("管理原项目的关联")).not.toBeInTheDocument();
});

it("新增简历后，项目关联选项无需刷新页面即可更新", async () => {
  render(<ExperienceWorkspace projects={[]} />);
  await screen.findByText("原项目");
  await waitFor(() => expect(screen.getByRole("button", { name: "原项目" })).toBeEnabled());
  resumes = [...resumes, { id: "r3", title: "新简历" }];
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: "r3", title: "新简历", filename: "新简历.txt", content: "内容", project_ids: [] }) }));
  fireEvent.change(screen.getByLabelText("上传简历"), { target: { files: [new File(["内容"], "新简历.txt")] } });
  await screen.findByText(/简历已保存/);
  fireEvent.click(screen.getByRole("button", { name: "原项目" }));
  expect(await screen.findByRole("checkbox", { name: "新简历" })).toBeInTheDocument();
});
