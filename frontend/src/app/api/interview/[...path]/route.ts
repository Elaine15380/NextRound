import { NextRequest, NextResponse } from "next/server";
import { backendFetch, BackendApiError } from "@/lib/server-api";

type Context = { params: Promise<{ path: string[] }> };

async function proxy(request: NextRequest, { params }: Context) {
  const token = request.cookies.get("access_token")?.value;
  if (!token) return NextResponse.json({ detail: "请先登录" }, { status: 401 });
  const { path } = await params;
  const joined = path.join("/");
  const id = "[0-9a-fA-F-]{36}";
  const library = new RegExp(`^(facts|projects|questions|search-runs|resumes|materials|experiences|tencent-docs|feishu|evidence|answers|tags|xiaohongshu)(/(${id}|resume|experiences|links|search|read|suggest-questions|search-questions|search-clues|search-runs|answers|sources|confirm|file|import|export|record|with-images|jd-images|jd-context|jd|rename|reorder|order|status|qrcode|refresh|xiaohongshu-search))*$`);
  const sessions = new RegExp(`^sessions(/(${id}|extract|confirmed-pairs|review|save-pair|question-links|parse-document|history|conversation))*$`);
  if (!library.test(joined) && !sessions.test(joined)) {
    return NextResponse.json({ detail: "Not found" }, { status: 404 });
  }
  const target = joined.startsWith("sessions") ? joined.replace(/^sessions/, "interview-sessions") : `interview-library/${joined}`;
  try {
    const imageRequest = request.method === "GET" && new RegExp(`^projects/${id}/jd-images/${id}$`).test(joined);
    const multipart = (request.method === "PUT" && new RegExp(`^materials/${id}/file$`).test(joined)) || joined === "sessions/parse-document" || (["resumes", "materials"].includes(joined) && request.method === "POST") || (joined === "projects/with-images" && request.method === "POST") || (/^projects\/[0-9a-fA-F-]{36}\/jd$/.test(joined) && request.method === "PUT");
    const rawBody = request.method !== "GET" && !multipart ? await request.text() : "";
    const data = await backendFetch(imageRequest ? `/api/v1/${target}/raw` : `/api/v1/${target}${request.nextUrl.search}`, {
      method: request.method,
      headers: { Authorization: `Bearer ${token}`, ...(imageRequest && request.headers.get("if-none-match") ? { "If-None-Match": request.headers.get("if-none-match")! } : {}) },
      ...(imageRequest ? { rawResponse: true, cache: "no-store" as const } : {}),
      ...(request.method === "GET" ? {} : { body: multipart ? await request.formData() : rawBody || undefined }),
    });
    if (imageRequest) {
      const image = data as Response;
      const headers = { "Cache-Control": "private, no-cache", "Vary": "Cookie", "X-Content-Type-Options": "nosniff", ...(image.headers.get("etag") ? { "ETag": image.headers.get("etag")! } : {}) };
      if (image.status === 304) return new Response(null, { status: 304, headers });
      const contentType = image.headers.get("content-type") || "";
      if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(contentType)) return NextResponse.json({ detail: "不支持的图片格式" }, { status: 415 });
      return new Response(image.body, { headers: { ...headers, "Content-Type": contentType } });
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
export async function DELETE(request: NextRequest, context: Context) {
  const { path } = await context.params;
  if (!/^(questions\/[0-9a-fA-F-]{36}\/answers\/|experiences\/)[0-9a-fA-F-]{36}$/.test(path.join("/"))) {
    return NextResponse.json({ detail: "Not found" }, { status: 404 });
  }
  return proxy(request, context);
}
