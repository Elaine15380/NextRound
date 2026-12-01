"use client";

import { useState } from "react";
import { apiClient } from "@/lib/api-client";
import { useLanguage } from "@/lib/ui-language";

type Document = { url: string; title: string };
type Material = { id: string; title: string; filename: string; resume_ids: string[]; project_ids: string[] };
const button = "inline-flex items-center justify-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-sm hover:bg-muted disabled:opacity-50";

export function FeishuImport({ onBeforeImport, onImported, onClose, updateTarget }: { updateTarget?: string | null; onBeforeImport: () => Promise<boolean>; onImported: (material: Material) => void; onClose: () => void }) {
  const tr = useLanguage();
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Document[]>([]);
  const [next, setNext] = useState("");
  const [searched, setSearched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ document: Document; content: string; content_hash: string } | null>(null);
  async function search(page = "") {
    if (!query.trim()) return;
    setBusy(true); setError(""); setPreview(null);
    try {
      const result = await apiClient.post<{ documents: Document[]; next_page: string }>("/interview/feishu/search", { query: query.trim(), page_token: page });
      setItems((old) => page ? [...old, ...result.documents] : result.documents); setNext(result.next_page); setSearched(true);
    } catch (e) { setError(e instanceof Error ? e.message : tr("搜索飞书文档失败。", "Could not search Feishu.")); } finally { setBusy(false); }
  }
  async function read(document: Document) {
    setBusy(true); setError(""); setPreview(null);
    try {
      const result = await apiClient.post<{ content: string; content_hash: string }>("/interview/feishu/read", { url: document.url });
      setPreview({ document, ...result });
    } catch (e) { setError(e instanceof Error ? e.message : tr("读取飞书文档失败。", "Could not read Feishu.")); } finally { setBusy(false); }
  }
  async function importDocument() {
    if (!preview || !await onBeforeImport()) return;
    setBusy(true); setError("");
    try {
      const item = await apiClient.post<Material>("/interview/feishu/import", { url: preview.document.url, title: preview.document.title, content_hash: preview.content_hash, ...(updateTarget ? { material_id: updateTarget } : {}) });
      onImported(item); onClose(); setPreview(null);
    } catch (e) { setError(e instanceof Error ? e.message : tr("导入飞书文档失败。", "Could not import Feishu.")); } finally { setBusy(false); }
  }
  return <div aria-label={tr("飞书文档导入", "Feishu document import")} className="mt-4 w-full space-y-3 rounded-lg border border-border p-4">
      <div className="flex items-center justify-between gap-2"><h3 className="font-medium">{tr("导入飞书文档", "Import from Feishu")}</h3><button type="button" className={button} aria-label={tr("关闭飞书导入", "Close Feishu import")} disabled={busy} onClick={onClose}>{tr("关闭", "Close")}</button></div>
      {!updateTarget && <p className="text-sm text-muted-foreground">{tr("搜索并预览后导入文字快照；飞书原件不会被修改，快照不会自动同步。", "Search and preview before importing a text snapshot. The original is unchanged and does not sync automatically.")}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {updateTarget && <p className="text-sm">{tr("请选择对应的原文，确认后将更新现有资料并保留关联。", "Select the original document to update this material and keep its links.")}</p>}
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void search(); }}><input aria-label={tr("搜索飞书文档", "Search Feishu documents")} maxLength={30} className="min-w-0 flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm" value={query} onChange={(event) => { setQuery(event.target.value); setItems([]); setNext(""); setSearched(false); setPreview(null); }} placeholder={tr("输入文档关键词", "Enter document keywords")} /><button className={button} disabled={busy || !query.trim()}>{tr("搜索", "Search")}</button></form>
      {searched && !items.length && <p className="text-sm text-muted-foreground">{tr("没有找到可导入的文档。", "No importable documents found.")}</p>}
      {items.map((item) => <div key={item.url} className="flex items-center justify-between gap-2 rounded-md border border-border p-2 text-sm"><span className="min-w-0 break-words">{item.title}</span><button type="button" className={button} disabled={busy} onClick={() => void read(item)}>{tr("预览", "Preview")}</button></div>)}
      {next && <button type="button" className={button} disabled={busy} onClick={() => void search(next)}>{tr("加载更多", "Load more")}</button>}
      {preview && <div className="space-y-2 rounded-md border border-border p-3"><h3 className="font-medium">{preview.document.title}</h3><pre className="whitespace-pre-wrap break-words text-sm">{preview.content}</pre><button type="button" className={button} disabled={busy} onClick={() => void importDocument()}>{updateTarget ? tr("更新资料", "Update material") : tr("导入项目资料", "Import material")}</button></div>}
    </div>;
}
