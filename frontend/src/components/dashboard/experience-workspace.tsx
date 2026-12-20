"use client";

import { useCallback, useEffect, useState } from "react";
import { BriefcaseBusiness, Plus } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { useLanguage } from "@/lib/ui-language";
import { buttonVariants } from "@/components/ui/button";
import { ResumeLibrary } from "./resume-library";
import { ProjectMaterials } from "./project-materials";
import type { Experience } from "./experience-picker";

type Project = { id: string; company: string; position: string };
type LinkOption = { id: string; title: string };
const primary = buttonVariants();
const secondary = buttonVariants({ variant: "outline", size: "sm" });
const headerAction = buttonVariants({ variant: "outline" });
const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

function LinkGroup({ title, items, selected, onChange, disabled }: {
  title: string; items: LinkOption[]; selected: string[]; onChange: (ids: string[]) => void; disabled: boolean;
}) {
  const tr = useLanguage();
  const [query, setQuery] = useState("");
  const visible = items.filter((item) => item.title.toLowerCase().includes(query.trim().toLowerCase()));
  const allSelected = items.length > 0 && items.every((item) => selected.includes(item.id));
  return <fieldset disabled={disabled} className="min-w-0 space-y-2">
    <legend className="sr-only">{title}</legend>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span aria-hidden="true" className="text-sm font-semibold">{title}</span>
      <input aria-label={tr(`搜索${title}`, `Search ${title}`)} className="min-w-0 rounded-md border border-input bg-background px-2 py-1 text-sm" placeholder={tr("搜索名称", "Search by name")} value={query} onChange={(event) => setQuery(event.target.value)} />
      <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" aria-label={tr(`全选${title}`, `Select all ${title}`)} disabled={!items.length} checked={allSelected} ref={(element) => { if (element) element.indeterminate = items.some((item) => selected.includes(item.id)) && !allSelected; }} onChange={() => onChange(allSelected ? [] : items.map((item) => item.id))} />{tr("全选", "Select all")}</label>
    </div>
    <div className="flex flex-wrap gap-3">{visible.map((item) => <label key={item.id} className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={selected.includes(item.id)} onChange={(event) => onChange(event.target.checked ? [...selected, item.id] : selected.filter((id) => id !== item.id))} />{item.title}</label>)}</div>
    {!items.length && <p className="text-sm text-muted-foreground">{tr("暂无可关联内容。", "No items available.")}</p>}
    {items.length > 0 && !visible.length && <p className="text-sm text-muted-foreground">{tr("没有匹配的内容。", "No matching items.")}</p>}
  </fieldset>;
}

export function ExperienceWorkspace({ projects }: { projects: Project[] }) {
  const tr = useLanguage();
  const [experiences, setExperiences] = useState<Experience[]>([]);
  const [resumes, setResumes] = useState<LinkOption[]>([]);
  const [materials, setMaterials] = useState<LinkOption[]>([]);
  const [ready, setReady] = useState(false);
  const [optionsReady, setOptionsReady] = useState(false);
  const [optionsError, setOptionsError] = useState("");
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [managingId, setManagingId] = useState<string | null>(null);
  const [resumeIds, setResumeIds] = useState<string[]>([]);
  const [materialIds, setMaterialIds] = useState<string[]>([]);
  const [baseline, setBaseline] = useState<{ resumeIds: string[]; materialIds: string[] }>({ resumeIds: [], materialIds: [] });
  const [busy, setBusy] = useState(false);
  const dirty = creating ? Boolean(name.trim() || resumeIds.length || materialIds.length)
    : managingId ? !sameIds(resumeIds, baseline.resumeIds) || !sameIds(materialIds, baseline.materialIds)
    : false;

  const load = useCallback(async () => {
    try { setExperiences(await apiClient.get<Experience[]>("/interview/experiences")); setReady(true); setError(""); }
    catch { setReady(false); setError(tr("无法读取项目经历，请刷新页面重试。", "Could not load experiences. Reload to retry.")); }
  }, [tr]);
  const loadOptions = useCallback(async () => {
    try {
      const allResumes: LinkOption[] = [];
      for (let skip = 0; ; skip += 100) {
        const page = await apiClient.get<LinkOption[]>(`/interview/resumes?skip=${skip}&limit=100`);
        allResumes.push(...page);
        if (page.length < 100) break;
      }
      const allMaterials = await apiClient.get<LinkOption[]>("/interview/materials");
      setResumes(allResumes); setMaterials(allMaterials); setOptionsReady(true); setOptionsError("");
    } catch { setOptionsReady(false); setOptionsError(tr("无法读取简历或项目资料，请刷新页面重试。", "Could not load resumes or materials. Reload to retry.")); }
  }, [tr]);
  useEffect(() => { void load(); void loadOptions(); }, [load, loadOptions]);
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const leave = (event: Event) => {
      if (!event.defaultPrevented && !window.confirm(tr("项目经历有未保存的修改，确定离开吗？", "You have unsaved experience changes. Leave anyway?"))) event.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    window.addEventListener("nextround:language-change", leave);
    window.addEventListener("nextround:material-leave", leave);
    return () => { window.removeEventListener("beforeunload", beforeUnload); window.removeEventListener("nextround:language-change", leave); window.removeEventListener("nextround:material-leave", leave); };
  }, [dirty, tr]);

  function discardChanges() {
    return !dirty || window.confirm(tr("项目经历有未保存的修改，确定放弃吗？", "Discard unsaved experience changes?"));
  }
  function openCreate() {
    if (!discardChanges()) return;
    setError(""); setManagingId(null); setName(""); setResumeIds([]); setMaterialIds([]); setCreating(true);
  }
  function openLinks(item: Experience) {
    if (busy || !optionsReady) return;
    if (!discardChanges()) return;
    if (managingId === item.id) { setManagingId(null); return; }
    setError(""); setCreating(false); setManagingId(item.id);
    setResumeIds(item.resume_ids); setMaterialIds(item.material_ids);
    setBaseline({ resumeIds: item.resume_ids, materialIds: item.material_ids });
  }
  async function create() {
    if (!name.trim() || !ready || !optionsReady) return;
    setBusy(true); setError("");
    try {
      await apiClient.post("/interview/experiences", { name: name.trim(), description: "", resume_ids: resumeIds, material_ids: materialIds });
      setName(""); setResumeIds([]); setMaterialIds([]); setCreating(false); await load();
    } catch (e) { setError(e instanceof Error ? e.message : tr("创建失败，请重试。", "Could not create. Try again.")); }
    finally { setBusy(false); }
  }
  async function saveLinks() {
    if (!managingId || !optionsReady) return;
    setBusy(true); setError("");
    try {
      await apiClient.put(`/interview/experiences/${managingId}/links`, { resume_ids: resumeIds, material_ids: materialIds, expected_resume_ids: baseline.resumeIds, expected_material_ids: baseline.materialIds });
      setManagingId(null); await load();
    } catch (e) { setError(e instanceof Error ? e.message : tr("保存关联失败，请重试。", "Could not save links. Try again.")); }
    finally { setBusy(false); }
  }
  const groups = <div className="grid gap-3"><LinkGroup title={tr("简历", "resumes")} items={resumes} selected={resumeIds} onChange={setResumeIds} disabled={busy || !optionsReady} /><LinkGroup title={tr("项目资料", "project materials")} items={materials} selected={materialIds} onChange={setMaterialIds} disabled={busy || !optionsReady} /></div>;
  const managed = experiences.find((item) => item.id === managingId);
  return <div data-experience-workspace>
    <ResumeLibrary projects={projects} experiences={experiences} experiencesReady={ready} onExperiencesChanged={load} onLibraryChanged={loadOptions} />
    <section className="mt-5 rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">{tr("项目经历", "Project experiences")}</h2><button type="button" className={primary} disabled={busy || !ready || !optionsReady} onClick={openCreate}><Plus size={16} />{tr("新建经历", "Add experience")}</button></div>
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
      {optionsError && <p role="alert" className="mt-3 text-sm text-destructive">{optionsError}</p>}
      {creating && <form className="mt-4 space-y-4 rounded-lg border border-border p-4" onSubmit={(event) => { event.preventDefault(); void create(); }}>
        <label className="block text-sm">{tr("项目经历名称", "Experience name")}<input aria-label={tr("项目经历名称", "Experience name")} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={name} maxLength={255} onChange={(event) => setName(event.target.value)} placeholder={tr("例如：Momenta 资源池借调", "For example: resource pool project")} /></label>
        {groups}
        <div className="flex gap-2"><button className={primary} disabled={busy || !name.trim() || !optionsReady}>{tr("创建项目经历", "Create experience")}</button><button type="button" className={secondary} disabled={busy} onClick={() => { if (discardChanges()) setCreating(false); }}>{tr("取消", "Cancel")}</button></div>
      </form>}
      <div className="mt-4 flex flex-wrap items-start gap-3">{experiences.map((item) => <div key={item.id} className="flex min-h-12 max-w-full items-center rounded-lg border border-border px-3 py-2" onClick={(event) => { if (!(event.target as HTMLElement).closest("button, input, form")) openLinks(item); }}>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h3 className="min-w-0 flex-1 break-words text-sm font-normal"><button type="button" className="flex items-start gap-2 text-left" disabled={busy || !optionsReady} aria-expanded={managingId === item.id} onClick={() => openLinks(item)}><BriefcaseBusiness size={16} className="mt-0.5 shrink-0" aria-hidden="true" /><span>{item.name}</span></button></h3>
        </div>
      </div>)}</div>
      {managed && <div className="mt-4 space-y-3 rounded-lg border border-border p-4" aria-label={tr(`管理${managed.name}的关联`, `Manage links for ${managed.name}`)}>
        <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold">{managed.name}</h3><button type="button" className={headerAction} disabled={busy} onClick={() => { if (discardChanges()) setManagingId(null); }}>{tr("收起", "Collapse")}</button></div>
        {groups}
        <div className="flex gap-2"><button type="button" className={headerAction} disabled={busy || !optionsReady || !dirty} onClick={() => void saveLinks()}>{tr("保存关联", "Save links")}</button></div>
      </div>}
    </section>
    <ProjectMaterials projects={projects} experiences={experiences} experiencesReady={ready} onExperiencesChanged={load} onLibraryChanged={loadOptions} />
  </div>;
}
