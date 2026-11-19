"use client";

import { useState } from "react";
import { apiClient } from "@/lib/api-client";
import { buttonVariants } from "@/components/ui/button";

type ImportItem = { content: string; answer: string; tags: string[] };
const input = "border-input placeholder:text-muted-foreground w-full rounded-md border bg-transparent px-3 py-2 text-sm";
const primary = buttonVariants();
const secondary = buttonVariants({ variant: "outline" });

export function parseQuestions(text: string): ImportItem[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const hasHeadings = lines.some((line) => /^##\s+\S/.test(line));
  if (hasHeadings) {
    const entries: ImportItem[] = [];
    let current: ImportItem | undefined;
    for (const line of lines) {
      const heading = line.match(/^##\s+(.+)$/);
      if (heading) { current = { content: heading[1]!.trim(), answer: "", tags: [] }; entries.push(current); }
      else if (current) current.answer += (current.answer ? "\n" : "") + line;
    }
    return entries.map((entry) => ({ ...entry, answer: entry.answer.trim() }));
  }
  if (lines.some((line) => /^(?:Q|问题)\s*[:：]\s*\S/i.test(line.trim()))) {
    const entries: ImportItem[] = [];
    let current: ImportItem | undefined;
    let inAnswer = false;
    for (const line of lines) {
      const question = line.trim().match(/^(?:Q|问题)\s*[:：]\s*(.+)$/i);
      const answer = line.trim().match(/^(?:A|回答|答案)\s*[:：]\s*(.*)$/i);
      if (question) { current = { content: question[1]!.trim(), answer: "", tags: [] }; entries.push(current); inAnswer = false; }
      else if (current && answer) { current.answer = answer[1] || ""; inAnswer = true; }
      else if (current && inAnswer) current.answer += (current.answer ? "\n" : "") + line;
      else if (current && line.trim()) current.content += "\n" + line;
    }
    return entries.map((entry) => ({ ...entry, answer: entry.answer.trim() }));
  }
  return lines.map((line) => line.trim().replace(/^(?:[-*•]\s+|\d+[.、)）]\s*)/, "").trim()).filter(Boolean).map((content) => ({ content, answer: "", tags: [] }));
}

export function QuestionLibraryTools({ onChanged }: { onChanged: () => Promise<void> }) {
  const [mode, setMode] = useState<"new" | "import" | null>(null);
  const [items, setItems] = useState<ImportItem[]>([]);
  const [sourceText, setSourceText] = useState("");
  const [newContent, setNewContent] = useState("");
  const [newAnswer, setNewAnswer] = useState("");
  const [tags, setTags] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const tagList = () => [...new Set(tags.split(/[,，\n]/).map((tag) => tag.trim().replace(/^#+/, "")).filter(Boolean))];

  async function upload(file: File) {
    if (file.size > 10 * 1024 * 1024) { setError("文件不能超过 10 MB。"); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      let text: string;
      if (/\.(md|txt)$/i.test(file.name)) text = await file.text();
      else if (/\.docx$/i.test(file.name)) {
        const form = new FormData(); form.set("file", file);
        const response = await fetch("/api/interview/sessions/parse-document", { method: "POST", body: form });
        const data = await response.json();
        if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "文件解析失败。");
        text = data.text;
      } else throw new Error("请使用 Markdown、TXT 或 DOCX 文件。");
      const parsed = parseQuestions(text);
      if (!parsed.length) throw new Error("没有识别到问题，请检查文件。");
      if (parsed.length > 100) throw new Error("单次最多导入 100 个问题，请分批导入。");
      setSourceText(text); setItems(parsed);
    } catch (e) { setError(e instanceof Error ? e.message : "文件读取失败。"); }
    finally { setBusy(false); }
  }
  async function save(entries: ImportItem[]) {
    setBusy(true); setError(""); setMessage("");
    try {
      if (entries.some((item) => !item.content.trim() || item.content.length > 5000 || item.answer.length > 20000)) throw new Error("请检查每道问题：问题不能为空且不超过 5000 字，回答不超过 20000 字。");
      await apiClient.post("/interview/questions/import", { source: mode === "new" ? "用户添加" : "用户导入", questions: entries.map((item) => ({ ...item, tags: tagList() })) });
      setItems([]); setNewContent(""); setNewAnswer(""); setTags(""); setMode(null);
      setMessage(`已保存 ${entries.length} 道问题。`);
      try { await onChanged(); } catch { setMessage("问题已保存，但列表刷新失败，请刷新页面查看。"); }
    } catch (e) { setError(e instanceof Error ? e.message : "保存失败，请稍后重试。"); }
    finally { setBusy(false); }
  }
  async function exportAll() {
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await apiClient.get<{ markdown: string }>("/interview/questions/export");
      const url = URL.createObjectURL(new Blob([result.markdown], { type: "text/markdown;charset=utf-8" }));
      const link = document.createElement("a"); link.href = url; link.download = "面试问题库.md"; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage("已导出全部问题和回答版本。");
    } catch (e) { setError(e instanceof Error ? e.message : "导出失败，请稍后重试。"); }
    finally { setBusy(false); }
  }
  return <div className="space-y-3">
    <div className="flex flex-wrap gap-2">
      <button className={primary} disabled={busy} onClick={() => { setMode(mode === "new" ? null : "new"); setError(""); }}>新建问题</button>
      <button className={secondary} disabled={busy} onClick={() => { setMode(mode === "import" ? null : "import"); setError(""); }}>导入问题</button>
      <button className={secondary} disabled={busy} onClick={() => void exportAll()}>导出全部 Markdown</button>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
    {mode && <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      {mode === "new" ? <><h2 className="font-semibold">新建问题</h2><label className="block text-sm">问题<textarea className={`${input} mt-1`} rows={2} maxLength={5000} value={newContent} onChange={(e) => setNewContent(e.target.value)} /></label><label className="block text-sm">回答（可选）<textarea className={`${input} mt-1`} rows={4} maxLength={20000} value={newAnswer} onChange={(e) => setNewAnswer(e.target.value)} /></label></> : <><h2 className="font-semibold">导入已有问题</h2><p className="text-xs text-muted-foreground">支持 Markdown、TXT 和 DOCX。普通文本按每行一道问题；Markdown 用二级标题（##）作为问题，其后内容作为回答；也支持“问题：”“回答：”格式。请核对拆分结果，最多 100 道。</p><label className={`${secondary} cursor-pointer`}>选择文件<input className="sr-only" type="file" accept=".md,.txt,.docx" disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void upload(file); }} /></label>{sourceText && <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">查看导入原文以便核对</summary><pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3">{sourceText}</pre></details>}{items.map((item, i) => <div key={i} className="space-y-2 rounded-md border border-border p-3"><label className="block text-sm">问题 {i + 1}<textarea className={`${input} mt-1`} rows={2} value={item.content} onChange={(e) => setItems((old) => old.map((v, n) => n === i ? { ...v, content: e.target.value } : v))} /></label><label className="block text-sm">回答（可选）<textarea className={`${input} mt-1`} rows={3} value={item.answer} onChange={(e) => setItems((old) => old.map((v, n) => n === i ? { ...v, answer: e.target.value } : v))} /></label><button className="text-sm text-muted-foreground underline" onClick={() => setItems((old) => old.filter((_, n) => n !== i))}>移除此项</button></div>)}</>}
      <label className="block text-sm">标签（多个标签用逗号分隔）<input className={`${input} mt-1`} placeholder="例如：自我介绍, 产品, 项目经历" value={tags} onChange={(e) => setTags(e.target.value)} /></label>
      <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy || (mode === "new" ? !newContent.trim() : !items.length)} onClick={() => void save(mode === "new" ? [{ content: newContent, answer: newAnswer, tags: [] }] : items)}>{mode === "new" ? "保存问题" : `确认导入 ${items.length} 道问题`}</button><button className={secondary} disabled={busy} onClick={() => setMode(null)}>收起</button></div>
    </section>}
  </div>;
}
