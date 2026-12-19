"use client";

import { useLanguage } from "@/lib/ui-language";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { questionOccurrenceKey, type QuestionOccurrence } from "@/lib/question-reading-order";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { buttonVariants } from "@/components/ui/button";

type Question = { id: string; content: string; tags?: string[] };
type Answer = { id: string; question_id: string; title: string; content: string; project_id: string | null };
type Project = { id: string; company: string; position: string };
const HIDDEN_VERSIONS_KEY = "nextround:question-hidden-answer-versions";
export function removeHiddenAnswerVersion(questionId: string, answerId: string) {
  try {
    const stored = JSON.parse(localStorage.getItem(HIDDEN_VERSIONS_KEY) || "{}");
    if (!stored || typeof stored !== "object" || !Array.isArray(stored[questionId])) return;
    stored[questionId] = stored[questionId].filter((id: unknown) => id !== answerId);
    if (!stored[questionId].length) delete stored[questionId];
    localStorage.setItem(HIDDEN_VERSIONS_KEY, JSON.stringify(stored));
  } catch { /* Browser storage may be unavailable. */ }
}

export const documentSurface = "min-w-0 p-3 sm:p-6";
export const documentPaper = "max-w-4xl";
export const questionTagStyle = "inline-flex max-w-full items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-sm text-foreground";

export const QuestionDocument = memo(function QuestionDocument({ questions, occurrences, answers, projects, loading, error, onRetry, onEdit, scrollTarget }: {
  questions: Question[]; occurrences?: QuestionOccurrence<Question>[]; answers: Answer[]; projects: Project[]; loading: boolean; error: boolean;
  onRetry: () => void; onEdit: (id: string) => void; scrollTarget?: { id: string; tag?: string } | null;
}) {
  const tr = useLanguage();
  const questionElements = useRef(new Map<string, HTMLElement>());
  const handledTarget = useRef<typeof scrollTarget>(null);
  const [collapsedQuestions, setCollapsedQuestions] = useState<Set<string>>(() => new Set());
  const [hiddenVersions, setHiddenVersions] = useState<Record<string, string[]>>({});
  useEffect(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(HIDDEN_VERSIONS_KEY) || "{}");
      if (stored && typeof stored === "object" && !Array.isArray(stored)) {
        setHiddenVersions(Object.fromEntries(Object.entries(stored).filter(([, value]) => Array.isArray(value) && value.every((id) => typeof id === "string"))));
      }
    } catch { /* Browser storage may be unavailable. */ }
  }, []);
  const entries = useMemo(() => occurrences ?? questions.map((question) => ({ question, tag: "" })), [occurrences, questions]);
  useLayoutEffect(() => {
    if (!scrollTarget) return;
    setCollapsedQuestions((previous) => {
      if (!previous.has(scrollTarget.id)) return previous;
      const next = new Set(previous); next.delete(scrollTarget.id); return next;
    });
  }, [scrollTarget]);
  useLayoutEffect(() => {
    if (!scrollTarget) { handledTarget.current = null; return; }
    if (!loading && !error && handledTarget.current !== scrollTarget && !collapsedQuestions.has(scrollTarget.id)) {
      const target = entries.find((item) => item.question.id === scrollTarget.id && item.tag === scrollTarget.tag)
        ?? entries.find((item) => item.question.id === scrollTarget.id);
      const element = target && questionElements.current.get(questionOccurrenceKey(target.tag, target.question.id));
      if (element) { element.scrollIntoView?.({ behavior: "instant", block: "start" }); handledTarget.current = scrollTarget; }
    }
  }, [scrollTarget, loading, error, entries, collapsedQuestions]);
  const answersByQuestion = useMemo(() => {
    const grouped = new Map<string, Answer[]>();
    for (const answer of answers) { const group = grouped.get(answer.question_id) || []; group.push(answer); grouped.set(answer.question_id, group); }
    return grouped;
  }, [answers]);
  const projectsById = useMemo(() => new Map(projects.map((project) => [project.id, project])), [projects]);
  if (loading) return <p role="status" className="p-6 text-sm text-muted-foreground">{tr("正在读取回答版本…", "Loading answer versions…")}</p>;
  if (error) return <div role="alert" className="p-6 text-sm">{tr("无法读取回答版本。", "Could not load answer versions.")} <button className="underline" onClick={onRetry}>{tr("重试", "Retry")}</button></div>;
  if (!entries.length) return <p className="p-6 text-sm text-muted-foreground">{tr("没有匹配的问题，可选择其他标签或新建问题。", "No matching questions. Select another tag or add a question.")}</p>;
  return <div className={documentSurface}>
    <div className={documentPaper}>
      {entries.map(({ question, tag }) => {
        const key = questionOccurrenceKey(tag, question.id);
        const collapsed = collapsedQuestions.has(question.id);
        const versions = answersByQuestion.get(question.id) || [];
        const hidden = hiddenVersions[question.id] || [];
        const visibleVersions = versions.filter((version) => !hidden.includes(version.id));
        return <article key={key} ref={(element) => { if (element) questionElements.current.set(key, element); else questionElements.current.delete(key); }} className="mb-10 scroll-mt-4 last:mb-0">
          <div className="flex items-start gap-3"><button type="button" className="mt-1 shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={collapsed ? tr("展开回答", "Expand answer") : tr("收起回答", "Collapse answer")} aria-expanded={!collapsed} onClick={() => setCollapsedQuestions((previous) => { const next = new Set(previous); if (next.has(question.id)) next.delete(question.id); else next.add(question.id); return next; })}>{collapsed ? <ChevronRight size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}</button><div role="heading" aria-level={2} className="nextround-rich-text min-w-0 flex-1 whitespace-pre-wrap text-xl font-semibold leading-relaxed tracking-tight [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6"><ReactMarkdown remarkPlugins={[remarkGfm]}>{question.content}</ReactMarkdown></div><button className={`${buttonVariants({ variant: "ghost", size: "sm" })} shrink-0`} onClick={() => onEdit(question.id)}>{tr("编辑问题", "Edit question")}</button></div>
          {!collapsed && <div>
          {(question.tags || []).length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{(question.tags || []).map((tag) => <span key={tag} className={questionTagStyle}>#{tag}</span>)}</div>}
          {versions.length ? <div className="mt-4 space-y-6"><div className="flex flex-wrap gap-2" role="group" aria-label={tr("选择回答版本", "Choose answer versions")}>{versions.map((version) => {
            const project = version.project_id ? projectsById.get(version.project_id) : undefined;
            const selected = !hidden.includes(version.id);
            return <button key={version.id} type="button" aria-pressed={selected} className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${selected ? "border-foreground bg-foreground text-background" : "border-border bg-transparent text-muted-foreground hover:text-foreground"}`} onClick={() => {
              const validIds = new Set(versions.map((item) => item.id));
              const nextHidden = hidden.filter((id) => validIds.has(id) && id !== version.id);
              if (selected) nextHidden.push(version.id);
              const next = { ...hiddenVersions, [question.id]: nextHidden };
              setHiddenVersions(next);
              try { localStorage.setItem(HIDDEN_VERSIONS_KEY, JSON.stringify(next)); } catch { /* Keep the choice in memory. */ }
            }}>{version.title === "基础版" && !version.project_id ? tr("基础版", "Base version") : version.title}{version.project_id && ` · ${project ? `${project.company} · ${project.position}` : tr("关联岗位", "Linked role")}`}</button>;
          })}</div>{visibleVersions.length ? visibleVersions.map((version) => <section key={version.id} aria-label={tr(`回答版本：${version.title}`, `Answer version: ${version.title}`)}>
              {versions.length > 1 && <div className="mb-2 text-xs text-muted-foreground">{version.title === "基础版" && !version.project_id ? tr("基础版", "Base version") : version.title}</div>}
              <div className="nextround-rich-text space-y-3 break-words text-[15px] leading-7 text-foreground/90 [&_p]:whitespace-pre-wrap [&_p]:mb-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6 [&_li]:mb-2 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-3 [&_a]:underline">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{version.content}</ReactMarkdown>
              </div>
            </section>) : <p className="text-sm text-muted-foreground">{tr("请选择要查看的版本。", "Select a version to view.")}</p>}</div> : <p className="mt-4 text-sm text-muted-foreground">{tr("暂无回答，点击“编辑问题”添加。", "No answer yet. Select Edit question to add one.")}</p>}
          </div>}
        </article>;
      })}
    </div>
  </div>;
});
