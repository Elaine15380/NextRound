import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthGuard } from "./auth-guard";

const mocks = vi.hoisted(() => ({ useAuth: vi.fn(), replace: vi.fn() }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: mocks.useAuth }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: mocks.replace }) }));

describe("AuthGuard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("等待登录检查时隐藏受保护内容", () => {
    mocks.useAuth.mockReturnValue({ isAuthenticated: false, isLoading: true });
    render(<AuthGuard><p>受保护内容</p></AuthGuard>);
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.queryByText("受保护内容")).not.toBeInTheDocument();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("登录后显示内容，未登录则跳转", async () => {
    mocks.useAuth.mockReturnValue({ isAuthenticated: true, isLoading: false });
    const { rerender } = render(<AuthGuard><p>受保护内容</p></AuthGuard>);
    expect(screen.getByText("受保护内容")).toBeInTheDocument();
    mocks.useAuth.mockReturnValue({ isAuthenticated: false, isLoading: false });
    rerender(<AuthGuard><p>受保护内容</p></AuthGuard>);
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/login"));
    expect(screen.queryByText("受保护内容")).not.toBeInTheDocument();
  });
});
