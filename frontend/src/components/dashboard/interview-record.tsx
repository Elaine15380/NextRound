"use client";

import { useLanguage } from "@/lib/ui-language";

import { useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { buttonVariants } from "@/components/ui/button";
import { RoundTranscript, type RoundSession } from "./round-transcript";

type TimelineItem = { id: string; date: string | null; event: string; notes: string };
type Round = { id: string; name: string; date: string | null; result: string; questions: string; summary: string; session_id: string | null; conversation_id?: string | null };
type RecordData = { revision: number; result: string; timeline: TimelineItem[]; rounds: Round[] };
type Session = RoundSession;
const input = "border-input w-full rounded-md border bg-transparent px-3 py-2 text-sm";
const primary = buttonVariants();
const secondary = buttonVariants({ variant: "outline" });

export function InterviewRecord({ projectId, sessions, onOpenReview, onDirtyChange, mode = "all", onSaved, onSessionChange }: { projectId: string; sessions: Session[]; onOpenReview: (id: string) => void; onDirtyChange: (dirty: boolean) => void; mode?: "all" | "record" | "rounds"; onSaved?: () => void; onSessionChange?: (session: RoundSession) => void }) {
  const tr = useLanguage();
  const [data, setData] = useState<RecordData | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pendingRounds, setPendingRounds] = useState<string[]>([]);
  const [editingEvents, setEditingEvents] = useState<string[]>([]);
  const hasPending = dirty || pendingRounds.length > 0;
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [roundWorking, setRoundWorking] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setData(await apiClient.get<RecordData>(`/interview/projects/${projectId}/record`)); setDirty(false); }
    catch { setError(tr("无法读取面试记录，请重试。", "Could not load interview records. Try again.")); }
    finally { setLoading(false); }
  }, [projectId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { onDirtyChange(hasPending); return () => onDirtyChange(false); }, [hasPending, onDirtyChange]);
  useEffect(() => {
    if (!hasPending) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasPending]);
  function edit(update: (current: RecordData) => RecordData) { setData((current) => current ? update(current) : current); setDirty(true); setNotice(""); }
  async function save() {
    if (!data) return false;
    if (!dirty) return true;
    if (data.timeline.some((item) => !item.event.trim()) || data.rounds.some((item) => !item.name.trim())) { setError(tr("请填写每条时间线事件和每轮面试的名称。", "Enter a name for every timeline event and interview round.")); return false; }
    setBusy(true); setError(""); setNotice("");
    try {
      const saved = await apiClient.put<RecordData>(`/interview/projects/${projectId}/record`, { expected_revision: data.revision, result: data.result, timeline: data.timeline, rounds: data.rounds });
      setData(saved); setDirty(false); setEditingEvents([]); setNotice(tr("面试记录已保存。", "Interview record saved.")); onSaved?.(); return true;
    } catch (e) { setError(e instanceof Error ? e.message : tr("保存失败，请稍后重试。", "Save failed. Please try again.")); return false; }
    finally { setBusy(false); }
  }
  if (loading) return <p role="status" className="py-4 text-sm text-muted-foreground">{tr("正在加载面试记录…", "Loading interview records…")}</p>;
  if (!data) return <div role="alert" className="py-4 text-sm">{error} <button className="underline" onClick={() => void load()}>{tr("重试", "Retry")}</button></div>;
  return <fieldset disabled={busy || roundWorking} className="space-y-6 pt-5">
    {dirty && <p className="text-xs text-muted-foreground">{tr("有未保存的修改", "Unsaved changes")}</p>}{error && <p role="alert" className="text-sm text-destructive">{error}</p>}{notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
    {mode !== "rounds" && <><section className="space-y-3 border-t border-border pt-5"><h3 className="font-semibold">{tr("最终结果", "Final outcome")}</h3><input aria-label={tr("最终结果", "Final outcome")} className={input} maxLength={255} placeholder={tr("例如：进行中、已通过、未通过或暂未收到结果", "For example: in progress, passed or awaiting result")} value={data.result} onChange={(e) => edit((v) => ({ ...v, result: e.target.value }))} /></section>
    <section className="space-y-3 border-t border-border pt-5"><div className="flex items-center justify-between gap-2"><h3 className="font-semibold">{tr("时间线", "Timeline")}</h3><button className={secondary} disabled={busy || data.timeline.length >= 200} onClick={() => { const id = crypto.randomUUID(); setEditingEvents((items) => [...items, id]); edit((v) => ({ ...v, timeline: [...v.timeline, { id, date: null, event: "", notes: "" }] })); }}><Plus size={15} />{tr("添加事件", "Add event")}</button></div>
      {!data.timeline.length && <p className="text-sm text-muted-foreground">{tr("还没有时间线，可添加投递、邀约、面试或结果等事件。", "No timeline yet. Add applications, invitations, interviews or outcomes.")}</p>}
      {data.timeline.some((item) => item.event.trim()) && <ol aria-label={tr("面试时间线", "Interview timeline")} className="ml-2 space-y-3 border-l border-border pl-4">{[...data.timeline].filter((item) => item.event.trim()).sort((a, b) => (a.date || "9999-12-31").localeCompare(b.date || "9999-12-31")).map((item) => <li key={item.id} className="relative text-sm"><span aria-hidden className="bg-primary absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full" /><span className="mr-2 text-xs text-muted-foreground">{item.date || tr("未设置日期", "No date set")}</span><span>{item.event}</span><button type="button" className="ml-3 text-xs text-muted-foreground underline" aria-label={`编辑时间线事件：${item.event}`} onClick={() => setEditingEvents((items) => items.includes(item.id) ? items : [...items, item.id])}>{tr("编辑", "Edit")}</button>{item.notes && <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{item.notes}</p>}</li>)}</ol>}
      {data.timeline.filter((item) => editingEvents.includes(item.id)).map((item) => <div key={item.id} className="space-y-2 rounded-lg bg-muted/40 p-3"><div className="flex items-center justify-between"><span className="text-sm font-medium">{tr("编辑事件", "Edit event")}</span><div className="flex gap-3">{item.event.trim() && <button type="button" className="text-xs text-muted-foreground underline" onClick={() => setEditingEvents((items) => items.filter((id) => id !== item.id))}>{tr("收起", "Collapse")}</button>}<button className="text-xs text-muted-foreground underline" disabled={busy} onClick={() => { if (window.confirm(tr("确定从记录中移除此事件？保存后生效。", "Remove this event? The change takes effect when saved."))) edit((v) => ({ ...v, timeline: v.timeline.filter((entry) => entry.id !== item.id) })); }}>{tr("移除", "Remove")}</button></div></div><div className="grid gap-2 sm:grid-cols-[180px_1fr]"><label className="text-sm">{tr("日期", "Date")}<input type="date" className={`${input} mt-1`} value={item.date || ""} onChange={(e) => edit((v) => ({ ...v, timeline: v.timeline.map((entry) => entry.id === item.id ? { ...entry, date: e.target.value || null } : entry) }))} /></label><label className="text-sm">{tr("事件", "Event")}<input className={`${input} mt-1`} maxLength={500} placeholder={tr("例如：一面邀约", "For example: first-round invitation")} value={item.event} onChange={(e) => edit((v) => ({ ...v, timeline: v.timeline.map((entry) => entry.id === item.id ? { ...entry, event: e.target.value } : entry) }))} /></label></div><label className="block text-sm">{tr("备注（可选）", "Notes (optional)")}<textarea className={`${input} mt-1`} rows={2} maxLength={5000} value={item.notes} onChange={(e) => edit((v) => ({ ...v, timeline: v.timeline.map((entry) => entry.id === item.id ? { ...entry, notes: e.target.value } : entry) }))} /></label></div>)}
    </section></>}
    {mode !== "record" && <section className="space-y-3"><div className={`flex flex-wrap items-center gap-2 ${mode === "rounds" ? "justify-end" : "justify-between"}`}>{mode !== "rounds" && <div><h3 className="font-semibold">{tr("面试轮次", "Interview rounds")}</h3><p className="mt-1 text-xs text-muted-foreground">{tr("按实际情况添加一面、二面或其他轮次。", "Add interview rounds as needed.")}</p></div>}{mode === "rounds" && <button className={primary} disabled={busy || !dirty} onClick={() => void save()}>{busy ? tr("正在保存…", "Saving…") : "保存"}</button>}<button className={secondary} disabled={busy || data.rounds.length >= 50} onClick={() => edit((v) => ({ ...v, rounds: [...v.rounds, { id: crypto.randomUUID(), name: ["一面", "二面", "三面"][v.rounds.length] || `第 ${v.rounds.length + 1} 轮`, date: null, result: "", questions: "", summary: "", session_id: null }] }))}><Plus size={15} />{tr("添加轮次", "Add round")}</button></div>
      {!data.rounds.length && <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">{tr("还没有轮次，添加后可记录问题和总结。", "No rounds yet. Add one to record questions and a summary.")}</p>}
      {data.rounds.map((round, index) => { const session = sessions.find((item) => item.id === round.session_id); return <article key={round.id} className="space-y-3 rounded-lg border border-border p-4"><div className="flex items-center justify-between"><h4 className="font-semibold">{tr("第", "Round")} {index + 1} {tr("条轮次记录", "record")}</h4><button className="text-xs text-muted-foreground underline" disabled={busy} onClick={() => { if (pendingRounds.includes(round.id)) { setError(tr("该轮问题清单有未确认的修改，请先确认。", "Confirm changes to this round’s questions first.")); return; } if (window.confirm(tr("确定从项目中移除此轮记录？已有复盘和问题库不会删除，保存后生效。", "Remove this round? Existing reviews and question bank entries will be kept."))) edit((v) => ({ ...v, rounds: v.rounds.filter((entry) => entry.id !== round.id) })); }}>{tr("移除", "Remove")}</button></div>
        <div className="grid gap-3 sm:grid-cols-3"><label className="text-sm">{tr("轮次名称", "Round name")}<input className={`${input} mt-1`} maxLength={100} value={round.name} onChange={(e) => edit((v) => ({ ...v, rounds: v.rounds.map((r) => r.id === round.id ? { ...r, name: e.target.value } : r) }))} /></label><label className="text-sm">{tr("面试日期", "Interview date")}<input type="date" className={`${input} mt-1`} value={round.date || ""} onChange={(e) => edit((v) => ({ ...v, rounds: v.rounds.map((r) => r.id === round.id ? { ...r, date: e.target.value || null } : r) }))} /></label><label className="text-sm">{tr("本轮结果", "Round outcome")}<input className={`${input} mt-1`} maxLength={255} placeholder={tr("例如：通过、待反馈", "For example: passed, awaiting feedback")} value={round.result} onChange={(e) => edit((v) => ({ ...v, rounds: v.rounds.map((r) => r.id === round.id ? { ...r, result: e.target.value } : r) }))} /></label></div>
        {round.questions && <label className="block text-sm">{tr("原有手动问题记录", "Previously added questions")}<textarea className={`${input} mt-1`} rows={4} maxLength={20000} placeholder={tr("每行记录一道问题", "One question per line")} value={round.questions} onChange={(e) => edit((v) => ({ ...v, rounds: v.rounds.map((r) => r.id === round.id ? { ...r, questions: e.target.value } : r) }))} /></label>}
        <label className="block text-sm">{tr("本轮总结", "Round summary")}<textarea className={`${input} mt-1`} rows={4} maxLength={20000} placeholder={tr("记录表现、收获和需要改进的地方", "Record your performance, takeaways and improvements")} value={round.summary} onChange={(e) => edit((v) => ({ ...v, rounds: v.rounds.map((r) => r.id === round.id ? { ...r, summary: e.target.value } : r) }))} /></label>
        {mode === "rounds" && round.session_id && !session && <p className="text-sm text-muted-foreground">{tr("关联的转写记录暂不可用，请刷新后重试。", "The linked transcript is unavailable. Refresh to retry.")}</p>}
        {mode === "rounds" && (!round.session_id || session) && <RoundTranscript projectId={projectId} roundId={round.id} roundName={round.name} session={session} ensureSaved={save} onSessionChange={(updated) => onSessionChange?.(updated)} onLinked={async () => { const updated = await apiClient.get<RecordData>(`/interview/projects/${projectId}/record`); setData(updated); setDirty(false); }} onWorkingChange={setRoundWorking} onPendingChange={(pending) => setPendingRounds((ids) => pending ? ids.includes(round.id) ? ids : [...ids, round.id] : ids.filter((id) => id !== round.id))} />}
        {mode === "rounds" && <div className="flex flex-wrap items-center gap-3"><button type="button" className={secondary} disabled={busy || roundWorking || !session?.confirmed_pairs?.length || Boolean(session.draft_pending) || pendingRounds.length > 0} onClick={() => { void (async () => { if (session && await save()) onOpenReview(session.id); })(); }}>{tr("开始本轮复盘", "Review this round")}</button><span className="text-xs text-muted-foreground">{tr("确认本轮问答后可进入对话复盘，调用模型可能产生费用。", "Confirm the questions and answers before reviewing in chat. Model charges may apply.")}</span></div>}
        {session?.review_result?.summary && <details className="text-sm text-muted-foreground"><summary className="cursor-pointer">{tr("查看之前保存的复盘摘要", "View saved review summary")}</summary><p className="mt-2 whitespace-pre-wrap">{session.review_result.summary}</p></details>}
        {round.conversation_id && <a className="text-xs underline" href={`/chat?id=${encodeURIComponent(round.conversation_id)}`}>{tr("查看之前的复盘对话", "View previous review conversation")}</a>}
      </article>; })}
      {mode === "rounds" && sessions.some((item) => !data.rounds.some((round) => round.session_id === item.id)) && <details className="rounded-lg border border-border p-3 text-sm"><summary className="cursor-pointer">{tr("查看未关联轮次的旧记录", "View older records without a linked round")}</summary>{sessions.filter((item) => !data.rounds.some((round) => round.session_id === item.id)).map((item) => <details key={item.id} className="mt-3"><summary className="cursor-pointer">{item.title}</summary><p className="mt-2 whitespace-pre-wrap text-muted-foreground">{item.raw_transcript}</p>{item.confirmed_pairs?.map((pair, index) => <p className="mt-2" key={index}>{pair.question}：{pair.answer}</p>)}{item.review_result?.summary && <p className="mt-2 whitespace-pre-wrap">{item.review_result.summary}</p>}</details>)}</details>}
    </section>}
    {mode !== "rounds" && <button className={primary} disabled={busy || !dirty} onClick={() => void save()}>{busy ? tr("正在保存…", "Saving…") : "保存"}</button>}
  </fieldset>;
}
