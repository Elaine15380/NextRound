import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const backendFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server-api", () => ({ backendFetch, BackendApiError: class extends Error {} }));
import { DELETE, GET, POST, PUT } from "./route";

it("项目经历、简历和资料关联只通过已登录的代理访问", async () => {
  const id = "12345678-1234-1234-1234-123456789012";
  const headers = { cookie: "access_token=test", "content-type": "application/json" };
  backendFetch.mockResolvedValue({ experience_ids: [id] });
  for (const path of [["resumes", id, "experiences"], ["materials", id, "experiences"], ["projects", id, "resume"]]) {
    const body = JSON.stringify(path[0] === "projects" ? { resume_id: id } : { experience_ids: [id] });
    const request = new NextRequest(`http://localhost/api/interview/${path.join("/")}`, { method: "PUT", headers, body });
    expect((await PUT(request, { params: Promise.resolve({ path }) })).status).toBe(200);
    expect(backendFetch).toHaveBeenLastCalledWith(`/api/v1/interview-library/${path.join("/")}`, expect.objectContaining({ method: "PUT", body }));
  }
  const path = ["experiences", id];
  const linksPath = ["experiences", id, "links"];
  const linksBody = JSON.stringify({ resume_ids: [id], material_ids: [] });
  const linksRequest = new NextRequest(`http://localhost/api/interview/${linksPath.join("/")}`, { method: "PUT", headers, body: linksBody });
  expect((await PUT(linksRequest, { params: Promise.resolve({ path: linksPath }) })).status).toBe(200);
  expect(backendFetch).toHaveBeenLastCalledWith(`/api/v1/interview-library/${linksPath.join("/")}`, expect.objectContaining({ method: "PUT", body: linksBody }));
  const request = new NextRequest(`http://localhost/api/interview/${path.join("/")}`, { method: "DELETE", headers });
  expect((await DELETE(request, { params: Promise.resolve({ path }) })).status).toBe(200);
  expect(backendFetch).toHaveBeenLastCalledWith(`/api/v1/interview-library/${path.join("/")}`, expect.objectContaining({ method: "DELETE" }));
  const anonymous = new NextRequest("http://localhost/api/interview/experiences");
  expect((await GET(anonymous, { params: Promise.resolve({ path: ["experiences"] }) })).status).toBe(401);
});

it("仅代理已登录用户的回答版本删除请求", async () => {
  const id = "12345678-1234-1234-1234-123456789012";
  const path = ["questions", id, "answers", id];
  const url = `http://localhost/api/interview/${path.join("/")}`;
  const anonymous = new NextRequest(url, { method: "DELETE" });
  expect((await DELETE(anonymous, { params: Promise.resolve({ path }) })).status).toBe(401);
  backendFetch.mockResolvedValue({ deleted: true });
  const request = new NextRequest(url, { method: "DELETE", headers: { cookie: "access_token=test" } });
  expect((await DELETE(request, { params: Promise.resolve({ path }) })).status).toBe(200);
  expect(backendFetch).toHaveBeenCalledWith(`/api/v1/interview-library/${path.join("/")}`, expect.objectContaining({ method: "DELETE", headers: { Authorization: "Bearer test" } }));
  const other = new NextRequest(`http://localhost/api/interview/questions/${id}`, { method: "DELETE", headers: { cookie: "access_token=test" } });
  expect((await DELETE(other, { params: Promise.resolve({ path: ["questions", id] }) })).status).toBe(404);
});

it("岗位图片使用授权的原始字节与必须校验的私有缓存", async () => {
  const id = "12345678-1234-1234-1234-123456789012";
  const path = ["projects", id, "jd-images", id];
  const anonymous = new NextRequest(`http://localhost/api/interview/${path.join("/")}`, { headers: { "if-none-match": '"abc"' } });
  expect((await GET(anonymous, { params: Promise.resolve({ path }) })).status).toBe(401);
  backendFetch.mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png", etag: '"abc"' } }));
  const request = new NextRequest(`http://localhost/api/interview/${path.join("/")}`, { headers: { cookie: "access_token=test" } });
  const response = await GET(request, { params: Promise.resolve({ path }) });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-cache");
  expect(response.headers.get("vary")).toBe("Cookie");
  expect(response.headers.get("etag")).toBe('"abc"');
  expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2, 3]);
  expect(backendFetch).toHaveBeenCalledWith(`/api/v1/interview-library/${path.join("/")}/raw`, expect.objectContaining({ rawResponse: true, cache: "no-store" }));
  backendFetch.mockResolvedValue(new Response(null, { status: 304, headers: { etag: '"abc"' } }));
  const cachedRequest = new NextRequest(`http://localhost/api/interview/${path.join("/")}`, { headers: { cookie: "access_token=test", "if-none-match": '"abc"' } });
  const cached = await GET(cachedRequest, { params: Promise.resolve({ path }) });
  expect(cached.status).toBe(304);
  expect(backendFetch).toHaveBeenLastCalledWith(`/api/v1/interview-library/${path.join("/")}/raw`, expect.objectContaining({ headers: expect.objectContaining({ "If-None-Match": '"abc"' }) }));
});

it("标签排序接口通过身份代理", async () => {
  backendFetch.mockResolvedValue({ paths: [] });
  const headers = { cookie: "access_token=test", "content-type": "application/json" };
  const get = new NextRequest("http://localhost/api/interview/tags/order", { headers });
  expect((await GET(get, { params: Promise.resolve({ path: ["tags", "order"] }) })).status).toBe(200);
  const post = new NextRequest("http://localhost/api/interview/tags/reorder", { method: "POST", headers, body: JSON.stringify({ parent: "", paths: ["一", "二"] }) });
  expect((await POST(post, { params: Promise.resolve({ path: ["tags", "reorder"] }) })).status).toBe(200);
});

it("全网检索通过身份代理，材料整理入口已移除", async () => {
  backendFetch.mockResolvedValue({ sources: [] });
  const id = "12345678-1234-1234-1234-123456789012";
  const request = new NextRequest(`http://localhost/api/interview/projects/${id}/search-clues`, { method: "POST", headers: { cookie: "access_token=test", "content-type": "application/json" }, body: "{}" });
  expect((await POST(request, { params: Promise.resolve({ path: ["projects", id, "search-clues"] }) })).status).toBe(200);
  expect(backendFetch).toHaveBeenCalledWith(`/api/v1/interview-library/projects/${id}/search-clues`, expect.objectContaining({ method: "POST" }));
  const removed = new NextRequest(`http://localhost/api/interview/projects/${id}/organize-sources`, { method: "POST", headers: { cookie: "access_token=test" } });
  expect((await POST(removed, { params: Promise.resolve({ path: ["projects", id, "organize-sources"] }) })).status).toBe(404);
});

it("岗位文字上下文通过身份代理", async () => {
  backendFetch.mockResolvedValue({ job_description: "岗位要求" });
  const id = "12345678-1234-1234-1234-123456789012";
  const request = new NextRequest(`http://localhost/api/interview/projects/${id}/jd-context`, { headers: { cookie: "access_token=test" } });
  expect((await GET(request, { params: Promise.resolve({ path: ["projects", id, "jd-context"] }) })).status).toBe(200);
  expect(backendFetch).toHaveBeenCalledWith(`/api/v1/interview-library/projects/${id}/jd-context`, expect.objectContaining({ method: "GET" }));
});

it("标签重命名请求通过身份代理", async () => {
  backendFetch.mockResolvedValue({ new_path: "项目/新" });
  const body = JSON.stringify({ old_path: "项目/旧", new_name: "新" });
  const request = new NextRequest("http://localhost/api/interview/tags/rename", { method: "POST", headers: { cookie: "access_token=test", "content-type": "application/json" }, body });
  expect((await POST(request, { params: Promise.resolve({ path: ["tags", "rename"] }) })).status).toBe(200);
  expect(backendFetch).toHaveBeenCalledWith("/api/v1/interview-library/tags/rename", expect.objectContaining({ method: "POST", body }));
});

it("无正文的面经检索请求可以转发", async () => {
  backendFetch.mockResolvedValue({ sources: [] });
  const id = "12345678-1234-1234-1234-123456789012";
  const request = new NextRequest(`http://localhost/api/interview/projects/${id}/search-questions`, { method: "POST", headers: { cookie: "access_token=test" } });
  const response = await POST(request, { params: Promise.resolve({ path: ["projects", id, "search-questions"] }) });
  expect(response.status).toBe(200);
  expect(backendFetch).toHaveBeenCalledWith(`/api/v1/interview-library/projects/${id}/search-questions`, expect.objectContaining({ method: "POST" }));
});

it("复盘问答整理及对话关联请求可通过代理", async () => {
  backendFetch.mockResolvedValue({ ok: true });
  const id = "12345678-1234-1234-1234-123456789012";
  const context = { params: Promise.resolve({ path: ["sessions", id, "extract"] }) };
  const request = new NextRequest(`http://localhost/api/interview/sessions/${id}/extract`, { method: "POST", headers: { cookie: "access_token=test" } });
  expect((await POST(request, context)).status).toBe(200);
  const linkRequest = new NextRequest(`http://localhost/api/interview/sessions/${id}/conversation`, { method: "PUT", headers: { cookie: "access_token=test", "content-type": "application/json" }, body: JSON.stringify({ conversation_id: id }) });
  expect((await PUT(linkRequest, { params: Promise.resolve({ path: ["sessions", id, "conversation"] }) })).status).toBe(200);
});

it("小红书登录和搜索请求通过身份代理", async () => {
  backendFetch.mockResolvedValue({ ok: true });
  const id = "12345678-1234-1234-1234-123456789012";
  const request = new NextRequest("http://localhost/api/interview/xiaohongshu/status", { method: "POST", headers: { cookie: "access_token=test" } });
  expect((await POST(request, { params: Promise.resolve({ path: ["xiaohongshu", "status"] }) })).status).toBe(200);
  const search = new NextRequest(`http://localhost/api/interview/projects/${id}/xiaohongshu-search`, { method: "POST", headers: { cookie: "access_token=test", "content-type": "application/json" }, body: JSON.stringify({ limit: 5 }) });
  expect((await POST(search, { params: Promise.resolve({ path: ["projects", id, "xiaohongshu-search"] }) })).status).toBe(200);
});
