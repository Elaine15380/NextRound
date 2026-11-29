import { afterEach, expect, it, vi } from "vitest";
import { backendFetch, BackendApiError } from "./server-api";

afterEach(() => vi.unstubAllGlobals());

it("转发原始响应时不解码或提前读取正文", async () => {
  const upstream = new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } });
  const readText = vi.spyOn(upstream, "text");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(upstream));
  const response = await backendFetch<Response>("/test-image", { rawResponse: true, cache: "no-store" });
  expect(response).toBe(upstream);
  expect(readText).not.toHaveBeenCalled();
  expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2, 3]);
});

it("原始响应仍然会检查后端错误状态", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: "不存在" }), { status: 404 })));
  await expect(backendFetch("/test-image", { rawResponse: true })).rejects.toBeInstanceOf(BackendApiError);
});

it("允许已验证的图片返回 304，交由浏览器复用缓存", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 304, headers: { etag: '"abc"' } })));
  const response = await backendFetch<Response>("/test-image", { rawResponse: true });
  expect(response.status).toBe(304);
});
