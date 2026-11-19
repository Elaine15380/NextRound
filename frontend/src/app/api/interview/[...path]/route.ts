import { NextRequest, NextResponse } from "next/server";
import { backendFetch, BackendApiError } from "@/lib/server-api";

type Context = { params: Promise<{ path: string[] }> };

async function proxy(request: NextRequest, { params }: Context) {
  const token = request.cookies.get("access_token")?.value;
  if (!token) return NextResponse.json({ detail: "请先登录" }, { status: 401 });
  const { path } = await params;
  const joined = path.join("/");
  const id = "[0-9a-fA-F-]{36}";
  const library = new RegExp(`^(facts|projects|questions|search-runs|resumes)(/(${id}|suggest-questions|search-questions|search-runs|answers|sources|confirm|file|import|export))*$`);
  const sessions = new RegExp(`^sessions(/(${id}|extract|confirmed-pairs|review|save-pair|parse-document|history))?$`);
  if (!library.test(joined) && !sessions.test(joined) && joined !== "revise") {
    return NextResponse.json({ detail: "Not found" }, { status: 404 });
  }
  const target = joined === "revise" ? "interview-reviews/revise" : joined.startsWith("sessions") ? joined.replace(/^sessions/, "interview-sessions") : `interview-library/${joined}`;
  try {
    const multipart = joined === "sessions/parse-document" || (joined === "resumes" && request.method === "POST");
    const data = await backendFetch(`/api/v1/${target}${request.nextUrl.search}`, {
      method: request.method,
      headers: { Authorization: `Bearer ${token}` },
      ...(request.method === "GET" ? {} : { body: multipart ? await request.formData() : JSON.stringify(await request.json()) }),
    });
    return NextResponse.json(data);
  } catch (error) {
    if (error instanceof BackendApiError) {
      const payload = error.data as { detail?: unknown; message?: unknown } | null;
      const detail = typeof payload?.detail === "string" ? payload.detail : typeof payload?.message === "string" ? payload.message : "请求失败，请检查输入。";
      return NextResponse.json({ detail }, { status: error.status });
    }
    return NextResponse.json({ detail: "请求失败，请稍后重试" }, { status: 500 });
  }
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
