import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { XiaohongshuSearch } from "./xiaohongshu-search";

const api = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ apiClient: api, ApiError: class extends Error { constructor(public status: number, message: string) { super(message); } } }));
beforeEach(() => { vi.resetAllMocks(); });

it("扫码登录后可以设置数量并搜索小红书", async () => {
  api.post.mockImplementation(async (path: string) => {
    if (path.endsWith("/status")) return api.post.mock.calls.filter(([p]) => p.endsWith("/status")).length === 1 ? { logged_in: false, ready: false } : { logged_in: true, ready: true };
    if (path.endsWith("/qrcode")) return { image: "aGVsbG8=", stage: "login_qrcode", logged_in: false };
    if (path.endsWith("/xiaohongshu-search")) return { id: "run", sources: [], questions: { questions: [] }, message: "结果" };
  });
  const onResult = vi.fn();
  render(<XiaohongshuSearch projectId="project-1" disabled={false} onResult={onResult} />);
  fireEvent.click(screen.getByRole("button", { name: "连接小红书" }));
  expect(await screen.findByAltText("小红书登录二维码")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "已扫码，检查登录" }));
  const count = await screen.findByLabelText("最多读取笔记");
  fireEvent.change(count, { target: { value: "10" } });
  fireEvent.click(screen.getByRole("button", { name: "检索小红书面经" }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith("/interview/projects/project-1/xiaohongshu-search", { limit: 10 }));
  expect(onResult).toHaveBeenCalledWith(expect.objectContaining({ id: "run" }));
});

it("服务不可用时提示，不误以为已登录", async () => {
  api.post.mockRejectedValue(new Error("小红书只读服务暂不可用"));
  render(<XiaohongshuSearch projectId="project-1" disabled={false} onResult={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "连接小红书" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("小红书只读服务暂不可用");
  expect(screen.queryByRole("button", { name: "检索小红书面经" })).not.toBeInTheDocument();
});

it("尚未收到扫码确认时解释当前状态，而不是要求输入短信验证码", async () => {
  api.post.mockImplementation(async (path: string) => path.endsWith("/status") ? { logged_in: false, ready: false, stage: "login_qrcode" } : { image: "aGVsbG8=", stage: "login_qrcode", logged_in: false });
  render(<XiaohongshuSearch projectId="project-1" disabled={false} onResult={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "连接小红书" }));
  expect(await screen.findByAltText("小红书登录二维码")).toBeInTheDocument();
  expect(screen.getByText(/此处无需输入短信验证码/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "已扫码，检查登录" }));
  expect(await screen.findByText(/尚未检测到扫码成功/)).toBeInTheDocument();
});

it("二维码过期时可以主动刷新，而不重新输入凭据", async () => {
  api.post.mockImplementation(async (path: string) => {
    if (path.endsWith("/status")) return { logged_in: false, ready: false, stage: "login_qrcode" };
    if (path.endsWith("/qrcode")) return { image: "b2xk", stage: "login_qrcode", logged_in: false };
    if (path.endsWith("/refresh")) return { image: "bmV3", stage: "login_qrcode", logged_in: false };
  });
  render(<XiaohongshuSearch projectId="project-1" disabled={false} onResult={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "连接小红书" }));
  expect(await screen.findByAltText("小红书登录二维码")).toHaveAttribute("src", "data:image/png;base64,b2xk");
  fireEvent.click(screen.getByRole("button", { name: "刷新二维码" }));
  await waitFor(() => expect(screen.getByAltText("小红书登录二维码")).toHaveAttribute("src", "data:image/png;base64,bmV3"));
  expect(api.post).toHaveBeenCalledWith("/interview/xiaohongshu/refresh");
});
