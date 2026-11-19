"use client";

import { useEffect, useState } from "react";
import { FileText, Upload } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { buttonVariants } from "@/components/ui/button";

type Project = { id: string; company: string; position: string };
type Resume = { id: string; title: string; content: string; filename: string; project_id: string | null; created_at: string };
const primary = buttonVariants();
const secondary = buttonVariants({ variant: "outline" });

export function ResumeLibrary({ projects }: { projects: Project[] }) {
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [selected, setSelected] = useState<Resume | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    const items: Resume[] = [];
    for (let skip = 0; ; skip += 100) {
      const page = await apiClient.get<Resume[]>(`/interview/resumes?skip=${skip}&limit=100`);
      items.push(...page);
      if (page.length < 100) break;
    }
    setResumes(items);
  }
  useEffect(() => { load().catch(() => setError("无法读取简历，请稍后重试。")); }, []);
  useEffect(() => {
    let active = true;
    let url = "";
    setPreviewUrl("");
    if (!selected) return;
    setPreviewLoading(true);
    apiClient.get<{ filename: string; base64: string }>(`/interview/resumes/${selected.id}/file`)
      .then((result) => {
        if (!active) return;
        const bytes = Uint8Array.from(atob(result.base64), (c) => c.charCodeAt(0));
        const ext = result.filename.toLowerCase().split(".").pop();
        const mime: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", txt: "text/plain", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
        url = URL.createObjectURL(new Blob([bytes], { type: mime[ext || ""] || "application/octet-stream" }));
        setPreviewUrl(url);
      })
      .catch(() => { if (active) setError("无法读取简历原文件，请稍后重试。"); })
      .finally(() => { if (active) setPreviewLoading(false); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [selected?.id]);

  async function upload(file: File) {
    if (file.size > 10 * 1024 * 1024) { setError("文件不能超过 10 MB。"); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const form = new FormData(); form.set("file", file); form.set("title", file.name.replace(/\.[^.]+$/, "") || file.name);
      const response = await fetch("/api/interview/resumes", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "上传失败，请稍后重试。");
      const saved = data as Resume;
      setResumes((items) => [saved, ...items]); setSelected(saved);
      setNotice("简历已保存，可在下方选择关联的面试项目。");
    } catch (e) { setError(e instanceof Error ? e.message : "上传失败，请稍后重试。"); }
    finally { setBusy(false); }
  }
  async function associate(item: Resume, projectId: string) {
    setBusy(true); setError(""); setNotice("");
    try {
      const updated = await apiClient.put<Resume>(`/interview/resumes/${item.id}`, { title: item.title, content: item.content, project_id: projectId || null });
      setResumes((items) => items.map((r) => r.id === updated.id ? updated : r));
      setSelected(updated); setNotice("关联项目已更新。");
    } catch (e) { setError(e instanceof Error ? e.message : "关联项目失败，请重试。"); }
    finally { setBusy(false); }
  }
  const extension = selected?.filename.toLowerCase().split(".").pop();
  const isImage = ["png", "jpg", "jpeg", "webp", "gif"].includes(extension || "");
  return <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="font-semibold">我的简历</h2><p className="mt-1 text-sm text-muted-foreground">保存不同版本，按需关联面试项目。</p></div>
      <label className={`${primary} cursor-pointer`}><Upload size={16} />{busy ? "正在处理…" : "上传简历"}<input type="file" className="sr-only" accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp,.gif" disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void upload(file); }} /></label>
    </div>
    <p className="mt-2 text-xs text-muted-foreground">支持 PDF、DOCX、TXT 和常见图片，最大 10 MB。上传和预览不会调用模型。</p>
    {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    {notice && <p role="status" className="mt-3 text-sm text-muted-foreground">{notice}</p>}
    <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{resumes.map((item) => {
      const project = projects.find((p) => p.id === item.project_id);
      return <button key={item.id} type="button" disabled={busy} aria-expanded={selected?.id === item.id} onClick={() => { setError(""); setNotice(""); setSelected(selected?.id === item.id ? null : item); }} className={`rounded-lg border p-4 text-left hover:border-foreground/40 ${selected?.id === item.id ? "border-foreground/50 bg-muted/40" : "border-border"}`}>
        <span className="flex items-center gap-2 font-medium"><FileText size={16} />{item.title}</span>
        <span className="mt-2 block text-xs text-muted-foreground">{project ? `${project.company} · ${project.position}` : item.project_id ? "关联项目不可用" : "未关联面试项目"}</span>
      </button>;
    })}</div>
    {!resumes.length && <p className="mt-4 text-sm text-muted-foreground">还没有简历，上传后即可查看。</p>}
    {selected && <div className="mt-5 space-y-4 border-t border-border pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold">{selected.title}</h3><p className="mt-1 text-xs text-muted-foreground">{selected.filename}</p></div><button className={secondary} onClick={() => setSelected(null)}>收起预览</button></div>
      <label className="block text-sm">关联面试项目<select className="border-input mt-1 w-full rounded-md border bg-transparent px-3 py-2 text-sm" disabled={busy} value={selected.project_id || ""} onChange={(e) => void associate(selected, e.target.value)}><option value="">暂不关联</option>{selected.project_id && !projects.some((p) => p.id === selected.project_id) && <option value={selected.project_id}>关联项目不可用</option>}{projects.map((p) => <option key={p.id} value={p.id}>{p.company} · {p.position}</option>)}</select></label>
      {previewLoading && <p role="status" className="text-sm text-muted-foreground">正在加载预览…</p>}
      {previewUrl && extension === "pdf" && <iframe title="简历预览" src={`/api/interview/resumes/${selected.id}/preview`} className="h-[min(70vh,720px)] w-full rounded-lg border border-border" />}
      {previewUrl && isImage && <img src={previewUrl} alt={`${selected.title}预览`} className="mx-auto max-h-[70vh] max-w-full rounded-lg border border-border object-contain" />}
      {previewUrl && !isImage && extension !== "pdf" && <div className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-lg border border-border p-4 text-sm"><p className="mb-3 text-xs text-muted-foreground">{extension === "docx" ? "Word 文件文字预览，排版可能不同；可下载原文件查看。" : "文字预览"}</p>{selected.content}</div>}
      {previewUrl && <a className={secondary} href={previewUrl} download={selected.filename}>下载原文件</a>}
    </div>}
  </section>;
}
