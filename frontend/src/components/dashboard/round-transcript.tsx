"use client";

import { useLanguage } from "@/lib/ui-language";

import { useEffect, useState } from "react";
import { Upload } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { buttonVariants } from "@/components/ui/button";

type Pair = { question: string; answer: string; source_excerpt: string; uncertainty: string };
export type RoundSession = { id: string; title: string; raw_transcript?: string; revision: number; draft_pairs: Pair[] | null; draft_pending?: boolean; confirmed_pairs: Pair[] | null; review_result?: { summary: string } | null };
type QuestionMatch = { pair_index: number; question_id: string; question: string; linked: boolean };
type QuestionMatches = { revision: number; matches: QuestionMatch[] };
type LoadedMatches = QuestionMatches & { sessionId: string };
const secondary = buttonVariants({ variant: "outline", size: "sm" });
const roundAction = buttonVariants({ variant: "outline" });

export function RoundTranscript({ projectId, roundId, roundName, session, ensureSaved, onLinked, onSessionChange, onPendingChange, onWorkingChange, onOpenReview, reviewBlocked }: {
  projectId: string; roundId: string; roundName: string; session?: RoundSession;
  onOpenReview?: (id: string) => void; reviewBlocked?: boolean;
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
  const [questionMatches, setQuestionMatches] = useState<LoadedMatches | null>(null);
  const sessionId = session?.id;
  const revision = session?.revision;
  const isConfirmed = Boolean(session?.confirmed_pairs?.length) && !edited && !showDraft && !session?.draft_pending;
  useEffect(() => { if (!edited) setPairs((showDraft || session?.draft_pending ? session?.draft_pairs : session?.confirmed_pairs) || session?.draft_pairs || []); }, [session, edited, showDraft]);
  useEffect(() => () => onPendingChange(false), [roundId]);
  useEffect(() => {
    if (!isConfirmed || !expanded || !sessionId) return;
    const controller = new AbortController();
    void apiClient.get<QuestionMatches>(
      `/interview/sessions/${sessionId}/question-links`, { signal: controller.signal },
    ).then((result) => {
      if (!controller.signal.aborted) setQuestionMatches(Array.isArray(result?.matches) ? { ...result, sessionId } : null);
    }).catch(() => {
      if (!controller.signal.aborted) setQuestionMatches(null);
    });
    return () => controller.abort();
  }, [isConfirmed, expanded, sessionId, revision]);

  async function updateQuestionLink(match: QuestionMatch) {
    if (!session || !isConfirmed || questionMatches?.sessionId !== session.id || questionMatches.revision !== session.revision) return;
    setWorking(true); onWorkingChange(true); setError(""); setNotice("");
    try {
      const updated = await apiClient.put<RoundSession>(`/interview/sessions/${session.id}/question-links`, {
        pair_index: match.pair_index,
        question_id: match.linked ? null : match.question_id,
        expected_revision: session.revision,
      });
      setQuestionMatches((current) => current && ({
        sessionId: session.id,
        revision: updated.revision,
        matches: current.matches.map((entry) => entry === match ? { ...entry, linked: !entry.linked } : entry),
      }));
      onSessionChange(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : tr("无法更新问题关联。", "Could not update the question link."));
    } finally {
      setWorking(false); onWorkingChange(false);
    }
  }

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
      <p className="flex-[1_1_16rem] text-xs text-muted-foreground">
        {onOpenReview
          ? tr("支持已转写的 Word、TXT、PDF 和图片（最大 10 MB）。确认问答后可复盘，整理与复盘可能产生费用。", "Upload a transcript as Word, TXT, PDF or an image (up to 10 MB). Confirm the Q&A before reviewing. AI processing may incur charges.")
          : tr("支持已转写的 Word、TXT、PDF 和图片（最大 10 MB）。整理问答可能产生费用。", "Upload a transcript as Word, TXT, PDF or an image (up to 10 MB). Organizing Q&A may incur charges.")}
      </p>
      <div className="ml-auto flex flex-wrap justify-end gap-2">
        <button
          type="button"
          className={roundAction}
          disabled={working || (!session && !file)}
          onClick={() => {
            if ((edited || session?.confirmed_pairs?.length) && !window.confirm(tr("重新整理会产生新的待确认草稿，现有已确认问答仍会保留。确定继续吗？", "A new draft will be created. Previously confirmed answers will be kept. Continue?"))) return;
            void organize();
          }}
        >
          {working ? tr("处理中…", "Processing…") : session ? tr("重新整理问答", "Reorganize Q&A") : tr("整理问答", "Organize Q&A")}
        </button>
        {onOpenReview && (
          <button
            type="button"
            className={roundAction}
            disabled={working || reviewBlocked || !isConfirmed}
            onClick={async () => { if (session && await ensureSaved()) onOpenReview(session.id); }}
          >
            {tr("开始本轮复盘", "Review this round")}
          </button>
        )}
      </div>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {(pairs.length > 0 || edited) && <div className="space-y-2"><div className="flex items-center justify-between gap-2"><h5 className="text-sm font-medium">{tr("本轮问答清单", "Questions and answers for this round")}</h5><button type="button" className="text-xs text-muted-foreground underline" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>{expanded ? tr("收起问答清单", "Collapse Q&A") : tr("展开问答清单", "Expand Q&A")}</button></div><div hidden={!expanded} className="space-y-2">{pairs.map((pair, index) => {
      const match = isConfirmed && questionMatches?.sessionId === sessionId && questionMatches?.revision === revision
        ? questionMatches?.matches.find((entry) => entry.pair_index === index)
        : undefined;
      return <div key={index} className="space-y-2 rounded-md border border-border p-3"><div className="flex items-start gap-2"><span className="pt-2 text-sm text-muted-foreground">{index + 1}.</span><textarea aria-label={`${tr("问题", "Question")} ${index + 1}`} className="border-input min-h-10 flex-1 rounded-md border bg-transparent px-3 py-2 text-sm" rows={2} maxLength={5000} value={pair.question} disabled={working} onChange={(e) => { setPairs((items) => items.map((item, i) => i === index ? { ...item, question: e.target.value } : item)); setEdited(true); onPendingChange(true); setNotice(""); }} /><button type="button" className="pt-2 text-xs text-muted-foreground underline" disabled={working} onClick={() => { setPairs((items) => items.filter((_, i) => i !== index)); setEdited(true); onPendingChange(true); }}>{tr("移除", "Remove")}</button>{isConfirmed && !match?.linked && pair.question && pair.answer ? <button type="button" className={secondary} disabled={working} onClick={() => void saveToLibrary(index)}>{tr("加入问题库", "Add to question bank")}</button> : null}</div><textarea aria-label={`${tr("回答", "Answer")} ${index + 1}`} placeholder={tr("候选人的回答", "Candidate’s answer")} className="border-input min-h-10 w-full rounded-md border bg-transparent px-3 py-2 text-sm" rows={3} maxLength={10000} value={pair.answer} disabled={working} onChange={(e) => { setPairs((items) => items.map((item, i) => i === index ? { ...item, answer: e.target.value } : item)); setEdited(true); onPendingChange(true); setNotice(""); }} />{pair.uncertainty && <p className="text-xs text-muted-foreground">{tr("待确认：", "To verify: ")}{pair.uncertainty}</p>}
        {match && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">
              {match.linked ? tr("已关联", "Linked question") : tr("相似题建议", "Similar question")}
            </span>
            <a className="min-w-0 max-w-full truncate underline" title={match.question} href={`?view=questions&read_question=${encodeURIComponent(match.question_id)}`}>
              {match.question}
            </a>
            <button type="button" className={secondary} disabled={working} onClick={() => void updateQuestionLink(match)}>
              {match.linked ? tr("取消关联", "Unlink") : tr("确认关联", "Confirm link")}
            </button>
          </div>
        )}
      </div>;
      })}
      <div className="flex flex-wrap gap-2"><button type="button" className={secondary} disabled={working || pairs.length >= 100} onClick={() => { setPairs((items) => [...items, { question: "", answer: "", source_excerpt: "", uncertainty: "" }]); setEdited(true); onPendingChange(true); }}>{tr("添加问题", "Add question")}</button>
      <button type="button" className={secondary} disabled={working || isConfirmed || !pairs.length || pairs.some((pair) => !pair.question.trim())} onClick={() => void confirm()}>{isConfirmed ? tr("已确认", "Confirmed") : edited && session?.confirmed_pairs?.length && !showDraft && !session?.draft_pending ? tr("保存修改", "Save changes") : tr("确认问题清单", "Confirm questions")}</button></div>
    </div></div>}
    {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
  </div>;
}
