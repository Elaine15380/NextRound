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
    const file = await backendFetch<{ filename: string; base64: string }>(`/api/v1/interview-library/resumes/${id}/file`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
    if (!file.filename.toLowerCase().endsWith(".pdf")) return NextResponse.json({ detail: "不支持预览此文件" }, { status: 415 });
    const bytes = Uint8Array.from(Buffer.from(file.base64, "base64"));
    return new Response(bytes, { headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'self'",
      "X-Frame-Options": "SAMEORIGIN",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    const status = error instanceof BackendApiError ? error.status : 502;
    return NextResponse.json({ detail: "无法读取简历，请稍后重试。" }, { status });
  }
}
