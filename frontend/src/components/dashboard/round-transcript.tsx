"use client";

import { useEffect, useState } from "react";
import { Upload } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { buttonVariants } from "@/components/ui/button";

type Pair = { question: string; answer: string; source_excerpt: string; uncertainty: string };
export type RoundSession = { id: string; title: string; raw_transcript?: string; revision: number; draft_pairs: Pair[] | null; draft_pending?: boolean; confirmed_pairs: Pair[] | null; review_result?: { summary: string } | null };
const secondary = buttonVariants({ variant: "outline", size: "sm" });

export function RoundTranscript({ projectId, roundId, roundName, session, ensureSaved, onLinked, onSessionChange, onPendingChange, onWorkingChange }: {
  projectId: string; roundId: string; roundName: string; session?: RoundSession;
  ensureSaved: () => Promise<boolean>; onLinked: (session: RoundSession) => Promise<void>;
  onSessionChange: (session: RoundSession) => void; onPendingChange: (pending: boolean) => void; onWorkingChange: (working: boolean) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pairs, setPairs] = useState<Pair[]>((session?.draft_pending ? session?.draft_pairs : session?.confirmed_pairs) || session?.draft_pairs || []);
  const [edited, setEdited] = useState(false);
  const [showDraft, setShowDraft] = useState(Boolean(session?.draft_pending));
  const [expanded, setExpanded] = useState(true);
  const isConfirmed = Boolean(session?.confirmed_pairs?.length) && !edited && !showDraft && !session?.draft_pending;
  useEffect(() => { if (!edited) setPairs((showDraft || session?.draft_pending ? session?.draft_pairs : session?.confirmed_pairs) || session?.draft_pairs || []); }, [session, edited, showDraft]);
  useEffect(() => () => onPendingChange(false), [roundId]);
  async function organize() {
    setWorking(true); onWorkingChange(true); setError(""); setNotice("");
    try {
      if (!await ensureSaved()) return;
      let current = session;
      if (!current) {
        if (!file) throw new Error("请先上传面试文字文件。");
        if (file.size > 10 * 1024 * 1024) throw new Error("文件不能超过 10 MB。");
        const form = new FormData(); form.set("file", file);
        const parsed = await apiClient.post<{ text: string }>("/interview/sessions/parse-document", form);
        current = await apiClient.post<RoundSession>("/interview/sessions", { project_id: projectId, round_id: roundId, title: `${roundName}复盘`, raw_transcript: parsed.text });
        onSessionChange(current);
        await onLinked(current);
        setFile(null);
      }
      const extracted = await apiClient.post<RoundSession>(`/interview/sessions/${current.id}/extract`);
      setShowDraft(true); setExpanded(true); onSessionChange(extracted); setPairs(extracted.draft_pairs || []); setEdited(false); onPendingChange(false);
      setNotice("已整理问题和回答，请确认或修改后保存。");
    } catch (e) { setError(e instanceof Error ? e.message : "整理失败，请稍后重试。"); }
    finally { setWorking(false); onWorkingChange(false); }
  }
  async function confirm() {
    if (!session || !pairs.length) return;
    setWorking(true); onWorkingChange(true); setError(""); setNotice("");
    try {
      const updated = await apiClient.put<RoundSession>(`/interview/sessions/${session.id}/confirmed-pairs`, { pairs, expected_revision: session.revision });
      setShowDraft(false); onSessionChange(updated); setPairs(updated.confirmed_pairs || []); setEdited(false); onPendingChange(false); setNotice("问答已确认并保存，可以逐题加入问题库。");
    } catch (e) { setError(e instanceof Error ? e.message : "保存失败，请稍后重试。"); }
    finally { setWorking(false); onWorkingChange(false); }
  }
  async function saveToLibrary(index: number) {
    if (!session) return;
    setWorking(true); onWorkingChange(true); setError(""); setNotice("");
    try {
      await apiClient.post(`/interview/sessions/${session.id}/save-pair`, { pair_index: index, expected_revision: session.revision, category: "面试复盘", title: session.title, question_id: null });
      const updated = await apiClient.get<RoundSession>(`/interview/sessions/${session.id}`);
      onSessionChange(updated); setNotice("问答已加入问题库。");
    } catch (e) { setError(e instanceof Error ? e.message : "保存失败，请稍后重试。"); }
    finally { setWorking(false); onWorkingChange(false); }
  }
  return <div className="space-y-3 rounded-lg bg-muted/30 p-3">
    <div className="flex flex-wrap items-center gap-2">
      {!session && <label className={`${secondary} ${working ? "pointer-events-none opacity-50" : "cursor-pointer"}`}><Upload size={15} />上传面试文字文件<input type="file" className="sr-only" accept=".txt,.docx,.pdf,.png,.jpg,.jpeg,.webp,.gif" disabled={working} onChange={(e) => { setFile(e.target.files?.[0] || null); setError(""); setNotice(""); e.target.value = ""; }} /></label>}
      {file && <span className="text-xs text-muted-foreground">{file.name}</span>}
      <button type="button" className={secondary} disabled={working || (!session && !file)} onClick={() => { if ((edited || session?.confirmed_pairs?.length) && !window.confirm("重新整理会产生新的待确认草稿，现有已确认问答仍会保留。确定继续吗？")) return; void organize(); }}>{working ? "处理中…" : session ? "重新整理问答" : "整理问答"}</button>
    </div>
    <p className="text-xs text-muted-foreground">支持已转写的 Word、TXT、PDF 和图片，最大 10 MB。整理时从文字中识别问题和回答，会调用模型并可能产生费用。</p>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {(pairs.length > 0 || edited) && <div className="space-y-2"><div className="flex items-center justify-between gap-2"><h5 className="text-sm font-medium">本轮问答清单</h5><button type="button" className="text-xs text-muted-foreground underline" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>{expanded ? "收起问答清单" : "展开问答清单"}</button></div><div hidden={!expanded} className="space-y-2">{pairs.map((pair, index) => <div key={index} className="space-y-2 rounded-md border border-border p-3"><div className="flex items-start gap-2"><span className="pt-2 text-sm text-muted-foreground">{index + 1}.</span><textarea aria-label={`问题 ${index + 1}`} className="border-input min-h-10 flex-1 rounded-md border bg-transparent px-3 py-2 text-sm" rows={2} maxLength={5000} value={pair.question} disabled={working} onChange={(e) => { setPairs((items) => items.map((item, i) => i === index ? { ...item, question: e.target.value } : item)); setEdited(true); onPendingChange(true); setNotice(""); }} /><button type="button" className="pt-2 text-xs text-muted-foreground underline" disabled={working} onClick={() => { setPairs((items) => items.filter((_, i) => i !== index)); setEdited(true); onPendingChange(true); }}>移除</button>{session?.confirmed_pairs?.length && !edited && !showDraft && !session?.draft_pending && pair.question && pair.answer ? <button type="button" className={secondary} disabled={working} onClick={() => void saveToLibrary(index)}>加入问题库</button> : null}</div><textarea aria-label={`回答 ${index + 1}`} placeholder="候选人的回答" className="border-input min-h-10 w-full rounded-md border bg-transparent px-3 py-2 text-sm" rows={3} maxLength={10000} value={pair.answer} disabled={working} onChange={(e) => { setPairs((items) => items.map((item, i) => i === index ? { ...item, answer: e.target.value } : item)); setEdited(true); onPendingChange(true); setNotice(""); }} />{pair.uncertainty && <p className="text-xs text-muted-foreground">待确认：{pair.uncertainty}</p>}</div>)}
      <div className="flex flex-wrap gap-2"><button type="button" className={secondary} disabled={working || pairs.length >= 100} onClick={() => { setPairs((items) => [...items, { question: "", answer: "", source_excerpt: "", uncertainty: "" }]); setEdited(true); onPendingChange(true); }}>添加问题</button>
      <button type="button" className={secondary} disabled={working || isConfirmed || !pairs.length || pairs.some((pair) => !pair.question.trim())} onClick={() => void confirm()}>{isConfirmed ? "已确认" : edited && session?.confirmed_pairs?.length && !showDraft && !session?.draft_pending ? "保存修改" : "确认问题清单"}</button></div>
    </div></div>}
    {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
  </div>;
}
