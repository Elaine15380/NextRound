"use client";

import { useLanguage } from "@/lib/ui-language";

import { useEffect, useRef, useState } from "react";
import { FileText, Upload } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { buttonVariants } from "@/components/ui/button";
import { ExperiencePicker, type Experience } from "./experience-picker";

type Project = { id: string; company: string; position: string };
type Resume = { id: string; title: string; content: string; filename: string; project_id: string | null; project_ids: string[]; created_at: string };
const primary = buttonVariants();
const secondary = buttonVariants({ variant: "outline" });

export function ResumeLibrary({ experiences = [], experiencesReady = true, onExperiencesChanged = async () => {}, onLibraryChanged = async () => {} }: { projects: Project[]; experiences?: Experience[]; experiencesReady?: boolean; onExperiencesChanged?: () => Promise<void>; onLibraryChanged?: () => Promise<void> }) {
  const tr = useLanguage();
  const fileInput = useRef<HTMLInputElement>(null);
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
  useEffect(() => { load().catch(() => setError(tr("无法读取简历，请稍后重试。", "Could not load resumes. Please try again."))); }, []);
  useEffect(() => {
    if (experiencesReady) setSelectedProjects((current) => {
      const next = current.filter((id) => experiences.some((item) => item.id === id));
      return next.length === current.length ? current : next;
    });
  }, [experiences, experiencesReady]);
  useEffect(() => {
    const guard = (event: Event) => {
      if (event.defaultPrevented) return;
      const changed = selected && JSON.stringify([...selectedProjects].sort()) !== JSON.stringify([...experiences.filter((item) => item.resume_ids.includes(selected.id)).map((item) => item.id)].sort());
      if (changed && !window.confirm(tr("简历关联有未保存的修改，切换语言将丢失这些修改。确定继续吗？", "Resume links have unsaved changes. Switching languages will discard them. Continue?"))) event.preventDefault();
    };
    window.addEventListener("nextround:language-change", guard);
    return () => window.removeEventListener("nextround:language-change", guard);
  }, [selected, selectedProjects, experiences, tr]);

  async function upload(file: File) {
    setBusy(true); setError(""); setNotice("");
    try {
      const form = new FormData(); form.set("file", file); form.set("title", file.name.replace(/\.[^.]+$/, "") || file.name);
      const response = await fetch("/api/interview/resumes", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : tr("上传失败，请稍后重试。", "Upload failed. Please try again."));
      const saved = data as Resume;
      setResumes((items) => [saved, ...items]); setSelected(saved); setSelectedProjects([]); void onLibraryChanged();
      setNotice(tr("简历已保存，可在下方选择关联的项目经历。", "Resume saved. Select project experiences below."));
    } catch (e) { setError(e instanceof TypeError ? tr("无法连接服务，请检查网络或稍后重试。", "Could not connect. Check your network and try again.") : e instanceof Error ? e.message : tr("上传失败，请稍后重试。", "Upload failed. Please try again.")); }
    finally { setBusy(false); }
  }
  async function associate(item: Resume, experienceIds: string[]) {
    setBusy(true); setError(""); setNotice("");
    try {
      await apiClient.put(`/interview/resumes/${item.id}/experiences`, { experience_ids: experienceIds });
      await onExperiencesChanged();
      setNotice(tr("项目经历关联已更新。", "Experience links updated."));
    } catch (e) { setError(e instanceof Error ? e.message : tr("关联项目经历失败，请重试。", "Could not update experience links.")); }
    finally { setBusy(false); }
  }
  return <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-semibold">{tr("我的简历", "My resumes")}</h2>
      <button type="button" className={primary} disabled={busy} onClick={() => fileInput.current?.click()}><Upload size={16} />{busy ? tr("正在处理…", "Processing…") : tr("上传简历", "Upload resume")}</button>
      <input ref={fileInput} aria-label={tr("上传简历", "Upload resume")} type="file" className="sr-only" accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp,.gif" disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void upload(file); }} />
    </div>
    {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    {notice && <p role="status" className="mt-3 text-sm text-muted-foreground">{notice}</p>}
    <div className="mt-4 flex flex-wrap items-start gap-3">{resumes.map((item) => {
      return <button key={item.id} type="button" disabled={busy || !experiencesReady} aria-expanded={selected?.id === item.id} onClick={() => { setError(""); setNotice(""); setSelected(selected?.id === item.id ? null : item); setSelectedProjects(experiences.filter((experience) => experience.resume_ids.includes(item.id)).map((experience) => experience.id)); }} className={`flex min-h-12 max-w-full items-center rounded-lg border px-3 py-2 text-left hover:border-foreground/40 ${selected?.id === item.id ? "border-foreground/50 bg-muted/40" : "border-border"}`}>
        <span className="flex items-start gap-2 text-sm font-normal"><FileText size={16} className="mt-0.5 shrink-0" /><span className="break-all">{item.title}</span></span>
      </button>;
    })}</div>
    {!resumes.length && <p className="mt-4 text-sm text-muted-foreground">{tr("还没有简历，上传后即可查看。", "No resumes yet. Upload one to get started.")}</p>}
    {selected && <div className="mt-4 space-y-3 rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold">{selected.title}</h3><div className="flex flex-wrap gap-2"><a className={secondary} href={`/api/interview/resumes/${selected.id}/preview`} target="_blank" rel="noopener noreferrer">{tr("查看简历", "View resume")}</a><button className={secondary} onClick={() => setSelected(null)}>{tr("收起", "Collapse")}</button></div></div>
      <div className="space-y-3">
        <ExperiencePicker experiences={experiences} value={selectedProjects} onChange={setSelectedProjects} disabled={busy || !experiencesReady} />
        <button type="button" className={secondary} disabled={busy || !experiencesReady || JSON.stringify([...selectedProjects].sort()) === JSON.stringify(experiences.filter((item) => item.resume_ids.includes(selected.id)).map((item) => item.id).sort())} onClick={() => void associate(selected, selectedProjects)}>{tr("保存关联", "Save links")}</button>
      </div>

    </div>}
  </section>;
}
