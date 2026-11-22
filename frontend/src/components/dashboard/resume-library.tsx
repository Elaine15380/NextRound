"use client";

import { useEffect, useState } from "react";
import { FileText, Upload } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { buttonVariants } from "@/components/ui/button";

type Project = { id: string; company: string; position: string };
type Resume = { id: string; title: string; content: string; filename: string; project_id: string | null; project_ids: string[]; created_at: string };
const primary = buttonVariants();
const secondary = buttonVariants({ variant: "outline" });

export function ResumeLibrary({ projects }: { projects: Project[] }) {
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [selected, setSelected] = useState<Resume | null>(null);
  const [selectedProjects, setSelectedProjects] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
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

  async function upload(file: File) {
    if (file.size > 10 * 1024 * 1024) { setError("文件不能超过 10 MB。"); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const form = new FormData(); form.set("file", file); form.set("title", file.name.replace(/\.[^.]+$/, "") || file.name);
      const response = await fetch("/api/interview/resumes", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "上传失败，请稍后重试。");
      const saved = data as Resume;
      setResumes((items) => [saved, ...items]); setSelected(saved); setSelectedProjects(saved.project_ids || []);
      setNotice("简历已保存，可在下方选择关联的面试项目。");
    } catch (e) { setError(e instanceof Error ? e.message : "上传失败，请稍后重试。"); }
    finally { setBusy(false); }
  }
  async function associate(item: Resume, projectIds: string[]) {
    setBusy(true); setError(""); setNotice("");
    try {
      const updated = await apiClient.put<Resume>(`/interview/resumes/${item.id}`, { title: item.title, content: item.content, project_ids: projectIds });
      setResumes((items) => items.map((r) => r.id === updated.id ? updated : r));
      setSelected(updated); setSelectedProjects(updated.project_ids); setNotice("关联项目已更新。");
    } catch (e) { setError(e instanceof Error ? e.message : "关联项目失败，请重试。"); }
    finally { setBusy(false); }
  }
  return <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="font-semibold">我的简历</h2><p className="mt-1 text-sm text-muted-foreground">保存不同版本，按需关联面试项目。</p></div>
      <label className={`${primary} cursor-pointer`}><Upload size={16} />{busy ? "正在处理…" : "上传简历"}<input type="file" className="sr-only" accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp,.gif" disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void upload(file); }} /></label>
    </div>
    <p className="mt-2 text-xs text-muted-foreground">支持 PDF、DOCX、TXT 和常见图片，最大 10 MB。上传和预览不会调用模型。</p>
    {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    {notice && <p role="status" className="mt-3 text-sm text-muted-foreground">{notice}</p>}
    <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{resumes.map((item) => {
      const linked = projects.filter((p) => (item.project_ids || []).includes(p.id));
      return <button key={item.id} type="button" disabled={busy} aria-expanded={selected?.id === item.id} onClick={() => { setError(""); setNotice(""); setSelected(selected?.id === item.id ? null : item); setSelectedProjects(item.project_ids || []); }} className={`rounded-lg border p-4 text-left hover:border-foreground/40 ${selected?.id === item.id ? "border-foreground/50 bg-muted/40" : "border-border"}`}>
        <span className="flex items-start gap-2 font-medium"><FileText size={16} className="mt-0.5 shrink-0" /><span className="break-all">{item.title}</span></span>
        <span className="mt-3 inline-flex rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">{linked.length ? `已关联 ${linked.length} 个岗位` : "未关联岗位"}</span>
      </button>;
    })}</div>
    {!resumes.length && <p className="mt-4 text-sm text-muted-foreground">还没有简历，上传后即可查看。</p>}
    {selected && <div className="mt-5 space-y-4 border-t border-border pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold">{selected.title}</h3><p className="mt-1 text-xs text-muted-foreground">{selected.filename}</p></div><div className="flex flex-wrap gap-2"><a className={primary} href={`/api/interview/resumes/${selected.id}/preview`} target="_blank" rel="noopener noreferrer">查看简历</a><button className={secondary} onClick={() => setSelected(null)}>收起</button></div></div>
      <fieldset className="space-y-3 rounded-lg border border-border p-4" disabled={busy}>
        <legend className="px-1 text-sm font-medium">关联面试项目</legend>
        <p className="text-xs text-muted-foreground">可选择多个岗位；已关联其他简历的岗位不可选择。</p>
        {(() => {
          const occupied = new Set(resumes.filter((r) => r.id !== selected.id).flatMap((r) => r.project_ids || []));
          const available = projects.filter((p) => !occupied.has(p.id));
          const allSelected = available.length > 0 && available.every((p) => selectedProjects.includes(p.id));
          return <>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={allSelected} disabled={!available.length} onChange={() => setSelectedProjects(allSelected ? selectedProjects.filter((id) => !available.some((p) => p.id === id)) : [...new Set([...selectedProjects, ...available.map((p) => p.id)])])} />全选可用岗位</label>
            <div className="grid gap-2 sm:grid-cols-2">{projects.map((p) => <label key={p.id} className={`flex items-center gap-2 rounded-md border border-border p-2 text-sm ${occupied.has(p.id) ? "text-muted-foreground opacity-50" : "cursor-pointer"}`}><input type="checkbox" disabled={occupied.has(p.id)} checked={selectedProjects.includes(p.id)} onChange={(e) => setSelectedProjects(e.target.checked ? [...selectedProjects, p.id] : selectedProjects.filter((id) => id !== p.id))} />{p.company} · {p.position}{occupied.has(p.id) && "（已关联其他简历）"}</label>)}</div>
            {!projects.length && <p className="text-sm text-muted-foreground">还没有面试项目。</p>}
            <button type="button" className={secondary} disabled={busy || JSON.stringify([...selectedProjects].sort()) === JSON.stringify([...(selected.project_ids || [])].sort())} onClick={() => void associate(selected, selectedProjects)}>保存关联</button>
          </>;
        })()}
      </fieldset>

    </div>}
  </section>;
}
