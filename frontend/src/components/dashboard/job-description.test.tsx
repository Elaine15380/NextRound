import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useState } from "react";
import { JobDescriptionField } from "./job-description-field";
import { JobDescription } from "./job-description";

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ apiClient: api }));
beforeEach(() => { vi.clearAllMocks(); api.get.mockResolvedValue([]); vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:test"), revokeObjectURL: vi.fn() })); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function Field() {
  const [value, setValue] = useState("已有文字");
  const [images, setImages] = useState<File[]>([]);
  return <JobDescriptionField value={value} onChange={setValue} images={images} onImagesChange={setImages} />;
}

it("上传图片只暂存原图，不识别或改变已有文字", () => {
  const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
  render(<Field />);
  fireEvent.change(screen.getByLabelText("上传 JD 图片"), { target: { files: [new File(["image"], "jd.png", { type: "image/png" })] } });
  expect(screen.queryByLabelText("岗位描述（文字可选）")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "查看或编辑文字描述" }));
  expect(screen.getByLabelText("岗位描述（文字可选）")).toHaveValue("已有文字");
  expect(screen.getByAltText("待保存的 JD 图片：jd.png")).toBeInTheDocument();
  expect(fetchMock).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "移除待保存图片" }));
  expect(screen.queryByAltText("待保存的 JD 图片：jd.png")).not.toBeInTheDocument();
});

it("可一次添加超过五张图片，包括大于 10 MB 的图片", () => {
  render(<Field />);
  const files = Array.from({ length: 6 }, (_, index) => new File(
    [index === 0 ? new Uint8Array(10 * 1024 * 1024 + 1) : "image"],
    `jd-${index}.png`, { type: "image/png" },
  ));
  fireEvent.change(screen.getByLabelText("上传 JD 图片"), { target: { files } });
  expect(screen.getAllByRole("button", { name: "移除待保存图片" })).toHaveLength(6);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("粘贴截图暂存为图片，普通文字粘贴不被拦截", () => {
  render(<Field />);
  const input = screen.getByLabelText("岗位描述（文字可选）");
  expect(fireEvent.paste(input, { clipboardData: { items: [{ kind: "string", type: "text/plain" }], files: [] } })).toBe(true);
  const image = new File(["image"], "", { type: "image/png" });
  expect(fireEvent.paste(input, { clipboardData: { items: [{ kind: "file", type: "image/png", getAsFile: () => image }], files: [] } })).toBe(false);
  expect(screen.getByAltText("待保存的 JD 图片：pasted-jd.png")).toBeInTheDocument();
  const pasteArea = screen.getByRole("textbox", { name: "粘贴 JD 图片" });
  expect(pasteArea).toHaveFocus();
  const second = new File(["image2"], "second.png", { type: "image/png" });
  fireEvent.paste(pasteArea, { clipboardData: { items: [{ kind: "file", type: "image/png", getAsFile: () => second }], files: [] } });
  expect(screen.getByAltText("待保存的 JD 图片：second.png")).toBeInTheDocument();
  expect(screen.queryByLabelText("岗位描述（文字可选）")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "查看或编辑文字描述" }));
  expect(screen.getByLabelText("岗位描述（文字可选）")).toHaveValue("已有文字");
});

it("编辑已有岗位时保存图片原文件并保留原有文字", async () => {
  const project = { id: "p1", company: "公司", position: "岗位", job_description: "原岗位描述" };
  api.put.mockResolvedValue(project);
  const onSaved = vi.fn();
  render(<JobDescription project={project} onSaved={onSaved} onDirtyChange={vi.fn()} />);
  await waitFor(() => expect(api.get).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("button", { name: "编辑 / 上传 JD 图片" }));
  const image = new File(["image"], "jd.webp", { type: "image/webp" });
  fireEvent.change(screen.getByLabelText("上传 JD 图片"), { target: { files: [image] } });
  fireEvent.click(screen.getByRole("button", { name: "保存岗位描述" }));
  await waitFor(() => expect(api.put).toHaveBeenCalled());
  const [path, form] = api.put.mock.calls[0]!;
  expect(path).toBe("/interview/projects/p1/jd");
  expect((form as FormData).get("job_description")).toBe("原岗位描述");
  expect((form as FormData).get("files")).toBe(image);
  expect(onSaved).toHaveBeenCalledWith(project);
});
