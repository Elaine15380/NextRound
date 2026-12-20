"use client";

import { useEffect, useRef, useState } from "react";
import { BookOpen, Upload } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { useLanguage } from "@/lib/ui-language";
import { FeishuImport } from "./feishu-import";
import { ExperiencePicker, type Experience } from "./experience-picker";
import { buttonVariants } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

type Project = { id: string; company: string; position: string };
type Material = { id: string; title: string; filename: string; resume_ids: string[]; project_ids: string[]; source_type?: string | null; has_source?: boolean };
type TencentDocument = { id: string; title: string; type: string };
const button = "inline-flex items-center justify-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-sm hover:bg-muted disabled:opacity-50";
const headerAction = buttonVariants({ variant: "outline" });

export function ProjectMaterials({ experiences = [], experiencesReady = true, onExperiencesChanged = async () => {}, onLibraryChanged = async () => {} }: { projects: Project[]; experiences?: Experience[]; experiencesReady?: boolean; onExperiencesChanged?: () => Promise<void>; onLibraryChanged?: () => Promise<void> }) {
  const tr = useLanguage();
  const [items, setItems] = useState<Material[]>([]);
  const [selected, setSelected] = useState<Material | null>(null);
  const [experienceIds, setExperienceIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [updateTarget, setUpdateTarget] = useState<string | null>(null);
  const [showTencent, setShowTencent] = useState(false);
  const [showFeishu, setShowFeishu] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TencentDocument[]>([]);
  const [searched, setSearched] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [preview, setPreview] = useState<{ document: TencentDocument; content: string; content_hash: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (experiencesReady) setExperienceIds((current) => {
      const next = current.filter((id) => experiences.some((item) => item.id === id));
      return next.length === current.length ? current : next;
    });
  }, [experiences, experiencesReady]);

  useEffect(() => {
    apiClient.get<Material[]>("/interview/materials")
      .then(setItems)
      .catch(() => setError(tr("无法读取项目资料，请刷新重试。", "Could not load project materials.")));
  }, [tr]);

  function choose(item: Material) { setSelected(item); setExperienceIds(experiences.filter((experience) => experience.material_ids.includes(item.id)).map((experience) => experience.id)); setError(""); }
  const sameIds = (left: string[], right: string[]) => left.length === right.length && left.every((id) => right.includes(id));
  const dirty = Boolean(selected && !sameIds(experienceIds, experiences.filter((item) => item.material_ids.includes(selected.id)).map((item) => item.id)));
  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const guardLanguage = (event: Event) => {
      if (!event.defaultPrevented && !window.confirm(tr("项目资料的关联尚未保存，离开将丢失修改。确定继续吗？", "Material links have unsaved changes. Leave anyway?"))) event.preventDefault();
    };
    window.addEventListener("beforeunload", guard);
    window.addEventListener("nextround:language-change", guardLanguage);
    window.addEventListener("nextround:material-leave", guardLanguage);
    return () => { window.removeEventListener("beforeunload", guard); window.removeEventListener("nextround:language-change", guardLanguage); window.removeEventListener("nextround:material-leave", guardLanguage); };
  }, [dirty, tr]);
  async function upload(file: File) {
    if (!await save()) return;
    setBusy(true); setError("");
    try {
      const form = new FormData(); form.append("file", file);
      const response = await fetch("/api/interview/materials", { method: "POST", body: form });
      const result = await response.json();
      if (!response.ok) throw new Error(typeof result.detail === "string" ? result.detail : tr("上传失败，请稍后重试。", "Upload failed. Please try again."));
      setItems((previous) => [result, ...previous]); choose(result); void onLibraryChanged();
    } catch (e) { setError(e instanceof TypeError ? tr("无法连接服务，请检查网络或稍后重试。", "Could not connect. Check your network and try again.") : e instanceof Error ? e.message : tr("上传失败，请稍后重试。", "Upload failed. Please try again.")); } finally { setBusy(false); }
  }
  function updateItem(item: Material) {
    setItems((previous) => previous.map((old) => old.id === item.id ? item : old));
    setSelected(item); setError(""); setNotice(tr("资料已更新。", "Material updated.")); void onLibraryChanged();
  }
  async function replaceFile(file: File) {
    if (!selected || !await save()) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const form = new FormData(); form.append("file", file);
      const response = await fetch(`/api/interview/materials/${selected.id}/file`, { method: "PUT", body: form });
      const result = await response.json();
      if (!response.ok) throw new Error(typeof result.detail === "string" ? result.detail : tr("更新失败。", "Update failed."));
      updateItem(result);
    } catch (e) { setError(e instanceof Error ? e.message : tr("更新失败。", "Update failed.")); } finally { setBusy(false); }
  }
  async function updateMaterial() {
    if (!selected) return;
    const legacyCloud = selected.filename === "飞书文档文字快照.md" || selected.filename === "腾讯文档文字快照.md";
    if (!selected.has_source && !legacyCloud) { replaceInput.current?.click(); return; }
    if (!await save()) return;
    setNotice(""); setError("");
    if (selected.has_source) {
      setBusy(true);
      try { updateItem(await apiClient.post<Material>(`/interview/materials/${selected.id}/refresh`, {})); }
      catch (e) { setError(e instanceof Error ? e.message : tr("更新失败。", "Update failed.")); } finally { setBusy(false); }
    } else if (legacyCloud) {
      setUpdateTarget(selected.id); setPreview(null); setResults([]); setSearched(false);
      setShowFeishu(selected.filename.startsWith("飞书")); setShowTencent(selected.filename.startsWith("腾讯"));
    }
  }
  async function save() {
    if (busy) return false;
    if (!selected || !dirty) return true;
    setBusy(true); setError("");
    try {
      await apiClient.put(`/interview/materials/${selected.id}/experiences`, { experience_ids: experienceIds });
      await onExperiencesChanged();
      return true;
    } catch { setError(tr("保存关联失败，请重试。", "Could not save links.")); return false; } finally { setBusy(false); }
  }
  async function selectItem(item: Material) {
    if (selected?.id === item.id) { await collapse(); return; }
    if (!dirty) { choose(item); return; }
    if (await save()) choose(item);
  }
  async function collapse() { if (!dirty || await save()) setSelected(null); }
  async function searchTencent(offset = 0) {
    if (!query.trim()) return;
    setBusy(true); setError(""); setPreview(null);
    try {
      const response = await apiClient.post<{ documents: TencentDocument[]; has_more: boolean; next_offset: number }>("/interview/tencent-docs/search", { query: query.trim(), offset });
      setResults((previous) => offset ? [...previous, ...response.documents] : response.documents);
      setHasMore(response.has_more); setNextOffset(response.next_offset); setSearched(true);
    } catch (e) { setError(e instanceof Error ? e.message : tr("搜索腾讯文档失败。", "Could not search Tencent Docs.")); } finally { setBusy(false); }
  }
  async function previewTencent(document: TencentDocument) {
    setBusy(true); setError(""); setPreview(null);
    try {
      const result = await apiClient.post<{ content: string; content_hash: string }>("/interview/tencent-docs/read", { file_id: document.id });
      setPreview({ document, content: result.content, content_hash: result.content_hash });
    } catch (e) { setError(e instanceof Error ? e.message : tr("读取腾讯文档失败。", "Could not read Tencent Docs.")); } finally { setBusy(false); }
  }
  async function importTencent() {
    if (!preview) return;
    if (!await save()) return;
    setBusy(true); setError("");
    try {
      const saved = await apiClient.post<Material>("/interview/tencent-docs/import", { file_id: preview.document.id, title: preview.document.title, content_hash: preview.content_hash, ...(updateTarget ? { material_id: updateTarget } : {}) });
      if (updateTarget) updateItem(saved); else { setItems((previous) => [saved, ...previous]); choose(saved); void onLibraryChanged(); } setUpdateTarget(null); setPreview(null); setShowTencent(false);
    } catch (e) { setError(e instanceof Error ? e.message : tr("导入腾讯文档失败。", "Could not import Tencent Docs.")); } finally { setBusy(false); }
  }
  return <section className="mt-5 rounded-xl border border-border bg-card p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-semibold">{tr("项目资料", "Project materials")}</h2>
      <input ref={fileInput} aria-label={tr("上传本地资料", "Upload local material")} type="file" className="sr-only" disabled={busy} accept=".pdf,.docx,.csv,.md,.txt,.png,.jpg,.jpeg,.webp,.gif" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void upload(file); }} />
      <input ref={replaceInput} aria-label={tr("选择更新文件", "Choose replacement file")} type="file" className="sr-only" accept=".pdf,.docx,.csv,.md,.txt,.png,.jpg,.jpeg,.webp,.gif" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void replaceFile(file); }} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild><button type="button" className={buttonVariants()} disabled={busy}><Upload size={16} />{busy ? tr("处理中…", "Processing…") : tr("上传资料", "Upload material")}</button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-max min-w-0 whitespace-nowrap">
          <DropdownMenuItem onSelect={() => fileInput.current?.click()}>{tr("上传本地资料", "Upload local material")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => { setUpdateTarget(null); setShowTencent(true); setShowFeishu(false); setError(""); }}>{tr("导入腾讯文档", "Import from Tencent Docs")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => { setUpdateTarget(null); setShowFeishu(true); setShowTencent(false); setError(""); }}>{tr("导入飞书文档", "Import from Feishu")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    {notice && <p role="status" className="mt-3 text-sm">{notice}</p>}
    {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    <div className="mt-4 flex flex-wrap items-start gap-3">{items.map((item) => <button key={item.id} type="button" className={`flex min-h-12 max-w-full items-center rounded-lg border px-3 py-2 text-left hover:border-foreground/40 disabled:opacity-50 ${selected?.id === item.id ? "border-foreground/50 bg-muted/40" : "border-border"}`} disabled={busy || !experiencesReady} aria-expanded={selected?.id === item.id} onClick={() => void selectItem(item)}><span className="flex min-w-0 items-start gap-2 text-sm font-normal"><BookOpen size={16} className="mt-0.5 shrink-0" aria-hidden="true" /><span className="break-words">{item.title}</span></span></button>)}{!items.length && <p className="text-sm text-muted-foreground">{tr("尚未上传项目资料。", "No project materials yet.")}</p>}</div>
    {selected && <div className="mt-4 space-y-3 rounded-lg border border-border p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{selected.title}</h3><div className="flex flex-wrap gap-2"><a className={headerAction} href={`/api/interview/materials/${selected.id}/preview`} target="_blank" rel="noopener noreferrer">{tr("查看资料", "View material")}</a><button type="button" className={headerAction} disabled={busy} onClick={() => void updateMaterial()}>{tr("更新资料", "Update material")}</button><button className={headerAction} disabled={busy} onClick={() => void collapse()}>{tr("收起", "Collapse")}</button></div></div>
      <ExperiencePicker experiences={experiences} value={experienceIds} onChange={setExperienceIds} disabled={busy || !experiencesReady} />
      <div className="flex items-center gap-3"><button type="button" className={button} disabled={busy || !experiencesReady || !dirty} onClick={() => void save()}>{busy ? tr("保存中…", "Saving…") : tr("保存关联", "Save links")}</button></div>
    </div>}
    {showTencent && <div aria-label={tr("腾讯文档导入", "Tencent document import")} className="mt-4 space-y-3 rounded-lg border border-border p-4"><div className="flex items-center justify-between gap-2"><h3 className="font-medium">{tr("导入腾讯文档", "Import from Tencent Docs")}</h3><button type="button" className={button} aria-label={tr("关闭腾讯导入", "Close Tencent import")} disabled={busy} onClick={() => setShowTencent(false)}>{tr("关闭", "Close")}</button></div><p className="text-sm text-muted-foreground">{tr("搜索并预览后，可将文字快照导入项目资料。腾讯文档原件不会被修改；导入的快照不会自动同步。", "Search and preview, then import a text snapshot. The original document is not changed and the snapshot does not sync automatically.")}</p>{updateTarget && <p className="text-sm">{tr("请选择对应的原文，确认后将更新现有资料并保留关联。", "Select the original document to update this material and keep its links.")}</p>}<form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void searchTencent(); }}><input aria-label={tr("搜索腾讯文档", "Search Tencent Docs")} className="min-w-0 flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm" value={query} onChange={(event) => { setQuery(event.target.value); setSearched(false); setResults([]); setHasMore(false); setPreview(null); }} placeholder={tr("输入文档名称关键词", "Enter a document title keyword")} /><button className={button} disabled={busy || !query.trim()}>{tr("搜索", "Search")}</button></form>
      {searched && !results.length && <p className="text-sm text-muted-foreground">{tr("没有找到匹配的文档。", "No matching documents.")}</p>}
      <div className="space-y-2">{results.map((document) => <div key={document.id} className="flex items-center justify-between gap-2 rounded-md border border-border p-2 text-sm"><span className="min-w-0 break-words">{document.title}</span><button type="button" className={button} disabled={busy} onClick={() => void previewTencent(document)}>{tr("预览", "Preview")}</button></div>)}</div>
      {hasMore && <button type="button" className={button} disabled={busy} onClick={() => void searchTencent(nextOffset)}>{tr("加载更多", "Load more")}</button>}
      {preview && <div className="space-y-2 rounded-md border border-border p-3"><h3 className="font-medium">{preview.document.title}</h3><pre className="whitespace-pre-wrap break-words text-sm">{preview.content}</pre><button type="button" className={button} disabled={busy} onClick={() => void importTencent()}>{updateTarget ? tr("更新资料", "Update material") : tr("导入项目资料", "Import material")}</button></div>}
    </div>}
    {showFeishu && <FeishuImport updateTarget={updateTarget} onBeforeImport={save} onClose={() => { setShowFeishu(false); setUpdateTarget(null); }} onImported={(item) => { if (updateTarget) updateItem(item); else { setItems((previous) => [item, ...previous]); choose(item); void onLibraryChanged(); } }} />}
  </section>;
}
