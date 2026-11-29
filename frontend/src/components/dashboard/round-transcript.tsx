"use client";

import { useLanguage } from "@/lib/ui-language";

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
  const tr = useLanguage();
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
        if (!file) throw new Error(tr("请先上传面试文字文件。", "Upload the interview transcript first."));
        if (file.size > 10 * 1024 * 1024) throw new Error(tr("文件不能超过 10 MB。", "Files cannot exceed 10 MB."));
        const form = new FormData(); form.set("file", file);
        const parsed = await apiClient.post<{ text: string }>("/interview/sessions/parse-document", form);
        current = await apiClient.post<RoundSession>("/interview/sessions", { project_id: projectId, round_id: roundId, title: `${roundName}复盘`, raw_transcript: parsed.text });
        onSessionChange(current);
        await onLinked(current);
        setFile(null);
      }
      const extracted = await apiClient.post<RoundSession>(`/interview/sessions/${current.id}/extract`);
      setShowDraft(true); setExpanded(true); onSessionChange(extracted); setPairs(extracted.draft_pairs || []); setEdited(false); onPendingChange(false);
      setNotice(tr("已整理问题和回答，请确认或修改后保存。", "Questions and answers are ready. Review and save them."));
    } catch (e) { setError(e instanceof Error ? e.message : tr("整理失败，请稍后重试。", "Could not organize questions. Please try again.")); }
    finally { setWorking(false); onWorkingChange(false); }
  }
  async function confirm() {
    if (!session || !pairs.length) return;
    setWorking(true); onWorkingChange(true); setError(""); setNotice("");
    try {
      const updated = await apiClient.put<RoundSession>(`/interview/sessions/${session.id}/confirmed-pairs`, { pairs, expected_revision: session.revision });
      setShowDraft(false); onSessionChange(updated); setPairs(updated.confirmed_pairs || []); setEdited(false); onPendingChange(false); setNotice(tr("问答已确认并保存，可以逐题加入问题库。", "Questions and answers confirmed. You can add them to the question bank."));
    } catch (e) { setError(e instanceof Error ? e.message : tr("保存失败，请稍后重试。", "Save failed. Please try again.")); }
    finally { setWorking(false); onWorkingChange(false); }
  }
  async function saveToLibrary(index: number) {
    if (!session) return;
    setWorking(true); onWorkingChange(true); setError(""); setNotice("");
    try {
      await apiClient.post(`/interview/sessions/${session.id}/save-pair`, { pair_index: index, expected_revision: session.revision, category: "面试复盘", title: session.title, question_id: null });
      const updated = await apiClient.get<RoundSession>(`/interview/sessions/${session.id}`);
      onSessionChange(updated); setNotice(tr("问答已加入问题库。", "Added to question bank."));
    } catch (e) { setError(e instanceof Error ? e.message : tr("保存失败，请稍后重试。", "Save failed. Please try again.")); }
    finally { setWorking(false); onWorkingChange(false); }
  }
  return <div className="space-y-3 rounded-lg bg-muted/30 p-3">
    <div className="flex flex-wrap items-center gap-2">
      {!session && <label className={`${secondary} ${working ? "pointer-events-none opacity-50" : "cursor-pointer"}`}><Upload size={15} />{tr("上传面试文字文件", "Upload interview transcript")}<input type="file" className="sr-only" accept=".txt,.docx,.pdf,.png,.jpg,.jpeg,.webp,.gif" disabled={working} onChange={(e) => { setFile(e.target.files?.[0] || null); setError(""); setNotice(""); e.target.value = ""; }} /></label>}
      {file && <span className="text-xs text-muted-foreground">{file.name}</span>}
      <button type="button" className={secondary} disabled={working || (!session && !file)} onClick={() => { if ((edited || session?.confirmed_pairs?.length) && !window.confirm(tr("重新整理会产生新的待确认草稿，现有已确认问答仍会保留。确定继续吗？", "A new draft will be created. Previously confirmed answers will be kept. Continue?"))) return; void organize(); }}>{working ? tr("处理中…", "Processing…") : session ? tr("重新整理问答", "Reorganize Q&A") : tr("整理问答", "Organize Q&A")}</button>
    </div>
    <p className="text-xs text-muted-foreground">{tr("支持已转写的 Word、TXT、PDF 和图片，最大 10 MB。整理时从文字中识别问题和回答，会调用模型并可能产生费用。", "Supports transcribed Word, TXT, PDF and image files up to 10 MB. Extracting questions and answers uses an AI model and may incur charges.")}</p>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {(pairs.length > 0 || edited) && <div className="space-y-2"><div className="flex items-center justify-between gap-2"><h5 className="text-sm font-medium">{tr("本轮问答清单", "Questions and answers for this round")}</h5><button type="button" className="text-xs text-muted-foreground underline" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>{expanded ? tr("收起问答清单", "Collapse Q&A") : tr("展开问答清单", "Expand Q&A")}</button></div><div hidden={!expanded} className="space-y-2">{pairs.map((pair, index) => <div key={index} className="space-y-2 rounded-md border border-border p-3"><div className="flex items-start gap-2"><span className="pt-2 text-sm text-muted-foreground">{index + 1}.</span><textarea aria-label={`${tr("问题", "Question")} ${index + 1}`} className="border-input min-h-10 flex-1 rounded-md border bg-transparent px-3 py-2 text-sm" rows={2} maxLength={5000} value={pair.question} disabled={working} onChange={(e) => { setPairs((items) => items.map((item, i) => i === index ? { ...item, question: e.target.value } : item)); setEdited(true); onPendingChange(true); setNotice(""); }} /><button type="button" className="pt-2 text-xs text-muted-foreground underline" disabled={working} onClick={() => { setPairs((items) => items.filter((_, i) => i !== index)); setEdited(true); onPendingChange(true); }}>{tr("移除", "Remove")}</button>{session?.confirmed_pairs?.length && !edited && !showDraft && !session?.draft_pending && pair.question && pair.answer ? <button type="button" className={secondary} disabled={working} onClick={() => void saveToLibrary(index)}>{tr("加入问题库", "Add to question bank")}</button> : null}</div><textarea aria-label={`${tr("回答", "Answer")} ${index + 1}`} placeholder={tr("候选人的回答", "Candidate’s answer")} className="border-input min-h-10 w-full rounded-md border bg-transparent px-3 py-2 text-sm" rows={3} maxLength={10000} value={pair.answer} disabled={working} onChange={(e) => { setPairs((items) => items.map((item, i) => i === index ? { ...item, answer: e.target.value } : item)); setEdited(true); onPendingChange(true); setNotice(""); }} />{pair.uncertainty && <p className="text-xs text-muted-foreground">{tr("待确认：", "To verify: ")}{pair.uncertainty}</p>}</div>)}
      <div className="flex flex-wrap gap-2"><button type="button" className={secondary} disabled={working || pairs.length >= 100} onClick={() => { setPairs((items) => [...items, { question: "", answer: "", source_excerpt: "", uncertainty: "" }]); setEdited(true); onPendingChange(true); }}>{tr("添加问题", "Add question")}</button>
      <button type="button" className={secondary} disabled={working || isConfirmed || !pairs.length || pairs.some((pair) => !pair.question.trim())} onClick={() => void confirm()}>{isConfirmed ? tr("已确认", "Confirmed") : edited && session?.confirmed_pairs?.length && !showDraft && !session?.draft_pending ? tr("保存修改", "Save changes") : tr("确认问题清单", "Confirm questions")}</button></div>
    </div></div>}
    {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
  </div>;
}
