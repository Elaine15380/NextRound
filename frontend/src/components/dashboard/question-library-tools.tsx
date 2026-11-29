"use client";

import { useLanguage } from "@/lib/ui-language";

import { useEffect, useState, type ReactNode } from "react";
import { apiClient } from "@/lib/api-client";
import { buttonVariants } from "@/components/ui/button";

type ImportItem = { content: string; answer: string; tags: string[]; tagText?: string };
const input = "border-input placeholder:text-muted-foreground w-full rounded-md border bg-transparent px-3 py-2 text-sm";
const primary = buttonVariants();
const secondary = buttonVariants({ variant: "outline" });

export function parseQuestions(text: string): ImportItem[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  // Markdown headings form a tree. The leaf is a question; its ancestors
  // form one hierarchical tag, e.g. #项目类问题/美团医药流量治理.
  type Node = { title: string; level: number; body: string[]; children: Node[] };
  const roots: Node[] = [];
  const stack: Node[] = [];
  const preamble: string[] = [];
  let fence: string | null = null;
  let hasMarkdownHeading = false;
  for (const line of lines) {
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1]!;
      if (!fence) fence = marker[0]!;
      else if (marker[0] === fence) fence = null;
      (stack.at(-1)?.body || preamble).push(line);
      continue;
    }
    const heading = !fence && line.match(/^ {0,3}(#{1,6})[ \t]+(.+?)\s*#*\s*$/);
    if (heading) {
      hasMarkdownHeading = true;
      const node: Node = { title: heading[2]!.trim(), level: heading[1]!.length, body: [], children: [] };
      while (stack.length && stack.at(-1)!.level >= node.level) stack.pop();
      if (stack.length) stack.at(-1)!.children.push(node); else roots.push(node);
      stack.push(node);
    } else (stack.at(-1)?.body || preamble).push(line);
  }
  if (hasMarkdownHeading) {
    const entries: ImportItem[] = [];
    if (preamble.join("\n").trim()) entries.push({ content: "未分类内容", answer: preamble.join("\n").trim(), tags: [] });
    function visit(node: Node, ancestors: string[]) {
      const path = [...ancestors, node.title];
      const body = node.body.join("\n").trim();
      if (node.children.length) {
        const parts = body.split("\n").map((line) => line.trim()).filter(Boolean);
        if (parts.length && parts.every((line) => /^\d+[.、)）]\s*\S/.test(line))) {
          for (const line of parts) entries.push({ content: line.replace(/^\d+[.、)）]\s*/, ""), answer: "", tags: [path.join("/")] });
        } else if (body) {
          // Do not silently discard material that appears before subsections.
          entries.push({ content: node.title, answer: body, tags: ancestors.length ? [ancestors.join("/")] : [node.title] });
        }
        node.children.forEach((child) => visit(child, path));
      } else {
        entries.push({ content: node.title, answer: body, tags: ancestors.length ? [ancestors.join("/")] : node.level === 1 ? [node.title] : [] });
      }
    }
    roots.forEach((node) => visit(node, []));
    return entries;
  }
  if (lines.some((line) => /^(?:Q|Question|问题)\s*[:：]\s*\S/i.test(line.trim()))) {
    const entries: ImportItem[] = [];
    let current: ImportItem | undefined;
    let inAnswer = false;
    for (const line of lines) {
      const question = line.trim().match(/^(?:Q|Question|问题)\s*[:：]\s*(.+)$/i);
      const answer = line.trim().match(/^(?:A|Answer|回答|答案)\s*[:：]\s*(.*)$/i);
      if (question) { current = { content: question[1]!.trim(), answer: "", tags: [] }; entries.push(current); inAnswer = false; }
      else if (current && answer) { current.answer = answer[1] || ""; inAnswer = true; }
      else if (current && inAnswer) current.answer += (current.answer ? "\n" : "") + line;
      else if (current && line.trim()) current.content += "\n" + line;
    }
    return entries.map((entry) => ({ ...entry, answer: entry.answer.trim() }));
  }
  return lines.map((line) => line.trim().replace(/^(?:[-*•]\s+|\d+[.、)）]\s*)/, "").trim()).filter(Boolean).map((content) => ({ content, answer: "", tags: [] }));
}

export function QuestionLibraryTools({ onChanged, search }: { onChanged: () => Promise<void>; search?: ReactNode }) {
  const tr = useLanguage();
  const [mode, setMode] = useState<"new" | "import" | null>(null);
  const [items, setItems] = useState<ImportItem[]>([]);
  const [sourceText, setSourceText] = useState("");
  const [newContent, setNewContent] = useState("");
  const [newAnswer, setNewAnswer] = useState("");
  const [tags, setTags] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    const guard = (event: Event) => {
      if (event.defaultPrevented) return;
      if ((newContent.trim() || newAnswer.trim() || tags.trim() || items.length > 0) && !window.confirm(tr("问题表单有未保存的内容，切换语言将丢失这些内容。确定继续吗？", "The question form has unsaved content. Switching languages will discard it. Continue?"))) event.preventDefault();
    };
    window.addEventListener("nextround:language-change", guard);
    return () => window.removeEventListener("nextround:language-change", guard);
  }, [newContent, newAnswer, tags, items.length, tr]);
  const tagList = () => [...new Set(tags.split(/[,，\n]/).map((tag) => tag.trim().replace(/^#+/, "")).filter(Boolean))];

  async function upload(file: File) {
    if (file.size > 10 * 1024 * 1024) { setError(tr("文件不能超过 10 MB。", "Files cannot exceed 10 MB.")); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      let text: string;
      if (/\.(md|txt)$/i.test(file.name)) text = await file.text();
      else if (/\.docx$/i.test(file.name)) {
        const form = new FormData(); form.set("file", file);
        const response = await fetch("/api/interview/sessions/parse-document", { method: "POST", body: form });
        const data = await response.json();
        if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : tr("文件解析失败。", "Could not parse the file."));
        text = data.text;
      } else throw new Error(tr("请使用 Markdown、TXT 或 DOCX 文件。", "Use a Markdown, TXT or DOCX file."));
      const parsed = parseQuestions(text);
      if (!parsed.length) throw new Error(tr("没有识别到问题，请检查文件。", "No questions were found. Check the file."));
      if (parsed.length > 500) throw new Error(tr("单次最多导入 500 个问题，请分批导入。", "Import up to 500 questions at a time."));
      setSourceText(text); setItems(parsed.map((item) => ({ ...item, tagText: item.tags.join(", ") })));
    } catch (e) { setError(e instanceof Error ? e.message : tr("文件读取失败。", "Could not read the file.")); }
    finally { setBusy(false); }
  }
  async function save(entries: ImportItem[]) {
    setBusy(true); setError(""); setMessage("");
    try {
      if (entries.some((item) => !item.content.trim() || item.content.length > 5000 || item.answer.length > 20000)) throw new Error(tr("请检查每道问题：问题不能为空且不超过 5000 字，回答不超过 20000 字。", "Questions must contain 1–5000 characters and answers at most 20000 characters."));
      const questions = entries.map((item) => ({
        content: item.content,
        answer: item.answer,
        tags: [...new Set([...(item.tagText === undefined ? item.tags : item.tagText.split(/[,，\n]/).map((tag) => tag.trim().replace(/^#+/, "")).filter(Boolean)), ...tagList()])],
      }));
      await apiClient.post("/interview/questions/import", { source: mode === "new" ? "用户添加" : "用户导入", questions });
      setItems([]); setNewContent(""); setNewAnswer(""); setTags(""); setMode(null);
      setMessage(tr(`已保存 ${entries.length} 道问题。`, `Saved ${entries.length} questions.`));
      try { await onChanged(); } catch { setMessage(tr("问题已保存，但列表刷新失败，请刷新页面查看。", "Questions were saved, but the list could not refresh. Reload the page.")); }
    } catch (e) { setError(e instanceof Error ? e.message : tr("保存失败，请稍后重试。", "Save failed. Please try again.")); }
    finally { setBusy(false); }
  }
  async function exportAll() {
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await apiClient.get<{ markdown: string }>("/interview/questions/export");
      const url = URL.createObjectURL(new Blob([result.markdown], { type: "text/markdown;charset=utf-8" }));
      const link = document.createElement("a"); link.href = url; link.download = "面试问题库.md"; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(tr("已导出全部问题和回答版本。", "Exported all questions and answer versions."));
    } catch (e) { setError(e instanceof Error ? e.message : tr("导出失败，请稍后重试。", "Export failed. Please try again.")); }
    finally { setBusy(false); }
  }
  return <>
    <div className="sticky top-0 z-30 flex flex-wrap gap-2 bg-background py-2">
      <button className={primary} disabled={busy} onClick={() => { setMode(mode === "new" ? null : "new"); setError(""); }}>{tr("新建问题", "New question")}</button>
      <button className={secondary} disabled={busy} onClick={() => { setMode(mode === "import" ? null : "import"); setError(""); }}>{tr("导入问题", "Import questions")}</button>
      <button className={secondary} disabled={busy} onClick={() => void exportAll()}>{tr("导出全部问题", "Export all questions")}</button>
      {search}
    </div>
    <div className="mb-4 space-y-3">
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
    {mode && <section className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
      {mode === "new" ? <><h2 className="font-semibold">{tr("新建问题", "New question")}</h2><label className="block text-sm">{tr("问题", "Question")}<textarea className={`${input} mt-1`} rows={2} maxLength={5000} value={newContent} onChange={(e) => setNewContent(e.target.value)} /></label><label className="block text-sm">{tr("回答（可选）", "Answer (optional)")}<textarea className={`${input} mt-1`} rows={4} maxLength={20000} value={newAnswer} onChange={(e) => setNewAnswer(e.target.value)} /></label></> : <><h2 className="font-semibold">{tr("导入已有问题", "Import existing questions")}</h2><p className="text-xs text-muted-foreground">{tr("支持 Markdown、TXT 和 DOCX。Markdown 按标题层级识别问题及分类标签；无标题的普通文本按每行一道题，也支持“问题：”“回答：”格式。请核对拆分结果，最多 500 道。", "Supports Markdown, TXT and DOCX. Markdown headings define questions and tags; plain text can use one question per line or question/answer labels. Review up to 500 imported questions.")}</p><label className={`${secondary} cursor-pointer`}>{tr("选择文件", "Choose file")}<input className="sr-only" type="file" accept=".md,.txt,.docx" disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void upload(file); }} /></label>{sourceText && <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">{tr("查看导入原文以便核对", "View imported text")}</summary><pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3">{sourceText}</pre></details>}{items.map((item, i) => <div key={i} className="space-y-2 rounded-md border border-border p-3"><label className="block text-sm">{tr("问题", "Question")} {i + 1}<textarea className={`${input} mt-1`} rows={2} value={item.content} onChange={(e) => setItems((old) => old.map((v, n) => n === i ? { ...v, content: e.target.value } : v))} /></label><label className="block text-sm">{tr("回答（可选）", "Answer (optional)")}<textarea className={`${input} mt-1`} rows={3} value={item.answer} onChange={(e) => setItems((old) => old.map((v, n) => n === i ? { ...v, answer: e.target.value } : v))} /></label><label className="block text-sm">{tr("问题", "Question")} {i + 1} {tr("标签（逗号分隔）", "tags (comma-separated)")}<input className={`${input} mt-1`} value={item.tagText ?? item.tags.join(", ")} onChange={(e) => setItems((old) => old.map((v, n) => n === i ? { ...v, tagText: e.target.value } : v))} /></label><button className="text-sm text-muted-foreground underline" onClick={() => setItems((old) => old.filter((_, n) => n !== i))}>{tr("移除此项", "Remove item")}</button></div>)}</>}
      <label className="block text-sm">{mode === "import" ? tr("额外添加到所有问题的标签（可选，逗号分隔）", "Tags for all questions (optional, comma-separated)") : tr("标签（多个标签用逗号分隔）", "Tags (comma-separated)")}<input className={`${input} mt-1`} placeholder={tr("例如：自我介绍, 产品, 项目经历", "For example: introduction, product, projects")} value={tags} onChange={(e) => setTags(e.target.value)} /></label>
      <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy || (mode === "new" ? !newContent.trim() : !items.length)} onClick={() => void save(mode === "new" ? [{ content: newContent, answer: newAnswer, tags: [] }] : items)}>{mode === "new" ? tr("保存问题", "Save question") : tr(`确认导入 ${items.length} 道问题`, `Import ${items.length} questions`)}</button><button className={secondary} disabled={busy} onClick={() => setMode(null)}>{tr("收起", "Collapse")}</button></div>
    </section>}
    </div>
  </>;
}
