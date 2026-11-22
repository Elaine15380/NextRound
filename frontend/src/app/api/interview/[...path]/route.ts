import { NextRequest, NextResponse } from "next/server";
import { backendFetch, BackendApiError } from "@/lib/server-api";

type Context = { params: Promise<{ path: string[] }> };

async function proxy(request: NextRequest, { params }: Context) {
  const token = request.cookies.get("access_token")?.value;
  if (!token) return NextResponse.json({ detail: "请先登录" }, { status: 401 });
  const { path } = await params;
  const joined = path.join("/");
  const id = "[0-9a-fA-F-]{36}";
  const library = new RegExp(`^(facts|projects|questions|search-runs|resumes|answers|tags|xiaohongshu)(/(${id}|suggest-questions|search-questions|search-runs|answers|sources|confirm|file|import|export|record|with-images|jd-images|jd-context|jd|revise|rename|reorder|order|status|qrcode|refresh|xiaohongshu-search))*$`);
  const sessions = new RegExp(`^sessions(/(${id}|extract|confirmed-pairs|review|save-pair|parse-document|history|conversation))*$`);
  if (!library.test(joined) && !sessions.test(joined) && joined !== "revise") {
    return NextResponse.json({ detail: "Not found" }, { status: 404 });
  }
  const target = joined === "revise" ? "interview-reviews/revise" : joined.startsWith("sessions") ? joined.replace(/^sessions/, "interview-sessions") : `interview-library/${joined}`;
  try {
    const multipart = joined === "sessions/parse-document" || (joined === "resumes" && request.method === "POST") || (joined === "projects/with-images" && request.method === "POST") || (/^projects\/[0-9a-fA-F-]{36}\/jd$/.test(joined) && request.method === "PUT");
    const rawBody = request.method !== "GET" && !multipart ? await request.text() : "";
    const data = await backendFetch(`/api/v1/${target}${request.nextUrl.search}`, {
      method: request.method,
      headers: { Authorization: `Bearer ${token}` },
      ...(request.method === "GET" ? {} : { body: multipart ? await request.formData() : rawBody || undefined }),
    });
    if (request.method === "GET" && new RegExp(`^projects/${id}/jd-images/${id}$`).test(joined)) {
      const image = data as { content_type: string; base64: string };
      if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(image.content_type)) return NextResponse.json({ detail: "不支持的图片格式" }, { status: 415 });
      return new Response(Uint8Array.from(Buffer.from(image.base64, "base64")), { headers: { "Content-Type": image.content_type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
    }
    const response = NextResponse.json(data);
    if (joined === "xiaohongshu/qrcode" || joined === "xiaohongshu/refresh") response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    if (error instanceof BackendApiError) {
      const payload = error.data as { detail?: unknown; message?: unknown; error?: { message?: unknown } } | null;
      const detail = typeof payload?.detail === "string" ? payload.detail : typeof payload?.message === "string" ? payload.message : typeof payload?.error?.message === "string" ? payload.error.message : "请求失败，请检查输入。";
      return NextResponse.json({ detail }, { status: error.status });
    }
    return NextResponse.json({ detail: "请求失败，请稍后重试" }, { status: 500 });
  }
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
