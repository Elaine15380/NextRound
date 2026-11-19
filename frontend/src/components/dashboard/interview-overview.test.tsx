import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { InterviewOverview } from "./interview-overview";

const query = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-query", () => ({ useQuery: query }));

describe("InterviewOverview", () => {
  it("links a saved project directly to its workspace", () => {
    query.mockReturnValue({
      isLoading: false,
      isError: false,
      data: [{ id: "project-1", company: "示例公司", position: "产品经理" }],
    });
    render(<InterviewOverview />);
    expect(screen.getByRole("link", { name: /产品经理/ })).toHaveAttribute(
      "href",
      "/interview?view=projects&project=project-1",
    );
  });
});
