import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("@/lib/server-api", () => ({
  backendFetch: mocks.fetch,
  BackendApiError: class extends Error { constructor(public status: number) { super(); } },
}));
import { GET } from "./route";

const id = "e04a7d44-35cb-4d10-bc21-68a504749cda";
const context = { params: Promise.resolve({ id }) };

describe("简历 PDF 预览", () => {
  it("未登录时拒绝访问", async () => {
    const response = await GET(new NextRequest(`http://localhost/api/interview/resumes/${id}/preview`), context);
    expect(response.status).toBe(401);
  });
  it("通过用户身份获取 PDF 并允许同源嵌入", async () => {
    mocks.fetch.mockResolvedValueOnce({ filename: "resume.pdf", base64: Buffer.from("%PDF-test").toString("base64") });
    const request = new NextRequest(`http://localhost/api/interview/resumes/${id}/preview`, { headers: { cookie: "access_token=test-token" } });
    const response = await GET(request, context);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'self'");
    expect(await response.text()).toBe("%PDF-test");
    expect(mocks.fetch).toHaveBeenCalledWith(`/api/v1/interview-library/resumes/${id}/file`, expect.objectContaining({ headers: { Authorization: "Bearer test-token" } }));
  });
  it("拒绝把其他格式当作 PDF 返回", async () => {
    mocks.fetch.mockResolvedValueOnce({ filename: "resume.docx", base64: "" });
    const request = new NextRequest(`http://localhost/api/interview/resumes/${id}/preview`, { headers: { cookie: "access_token=test-token" } });
    expect((await GET(request, context)).status).toBe(415);
  });
});
