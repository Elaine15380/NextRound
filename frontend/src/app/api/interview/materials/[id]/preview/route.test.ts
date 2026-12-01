import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("@/lib/server-api", () => ({ backendFetch: mocks.fetch, BackendApiError: class extends Error { constructor(public status: number) { super(); } } }));
import { GET } from "./route";

const id = "e04a7d44-35cb-4d10-bc21-68a504749cda";
const context = { params: Promise.resolve({ id }) };

it("CSV 安全显示为表格，并保留原文件供下载", async () => {
  const original = Buffer.from("col1,col2\n1,2");
  mocks.fetch.mockResolvedValue({ filename: "资料.csv", content: "名称\t<script>\n内容\t值", base64: original.toString("base64") });
  const url = `http://localhost/api/interview/materials/${id}/preview`;
  const headers = { cookie: "access_token=test-token" };
  const preview = await GET(new NextRequest(url, { headers }), context);
  const html = await preview.text();
  expect(preview.headers.get("content-type")).toContain("text/html");
  expect(html).toContain("<td>名称</td><td>&lt;script&gt;</td>");
  expect(html).not.toContain("<script>");
  const download = await GET(new NextRequest(`${url}?download=1`, { headers }), context);
  expect(download.headers.get("content-disposition")).toContain("attachment");
  expect(Buffer.from(await download.arrayBuffer())).toEqual(original);
});
