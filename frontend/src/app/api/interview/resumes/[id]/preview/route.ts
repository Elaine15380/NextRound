import { NextRequest, NextResponse } from "next/server";
import { backendFetch, BackendApiError } from "@/lib/server-api";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const token = request.cookies.get("access_token")?.value;
  if (!token) return NextResponse.json({ detail: "请先登录" }, { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ detail: "文件不存在" }, { status: 404 });
  }
  try {
    const file = await backendFetch<{ filename: string; base64: string; content: string }>(`/api/v1/interview-library/resumes/${id}/file`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
    const extension = file.filename.toLowerCase().split(".").pop() || "";
    const headers = {
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'",
      "X-Frame-Options": "SAMEORIGIN",
      "X-Content-Type-Options": "nosniff",
    };
    if (extension === "docx") {
      const escape = (text: string) => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
      const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(file.filename)}</title><style>body{margin:0;background:#f3f3f1;color:#242424;font:16px/1.8 system-ui,sans-serif}.sheet{box-sizing:border-box;max-width:850px;min-height:100vh;margin:auto;padding:48px;background:white;white-space:pre-wrap;overflow-wrap:anywhere}.note{color:#777;font-size:13px;margin-bottom:24px}</style><main class="sheet"><div class="note">Word 文字预览，原文件排版可能不同。</div>${escape(file.content)}</main></html>`;
      return new Response(html, { headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
    }
    const types: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", txt: "text/plain; charset=utf-8" };
    if (!types[extension]) return NextResponse.json({ detail: "不支持预览此文件" }, { status: 415 });
    const bytes = Uint8Array.from(Buffer.from(file.base64, "base64"));
    return new Response(bytes, { headers: { ...headers, "Content-Type": types[extension] } });
  } catch (error) {
    const status = error instanceof BackendApiError ? error.status : 502;
    return NextResponse.json({ detail: "无法读取简历，请稍后重试。" }, { status });
  }
}
