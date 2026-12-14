"use client";

import { useLanguage } from "@/lib/ui-language";

import { memo, useEffect, useMemo, useRef } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { buttonVariants } from "@/components/ui/button";

type Question = { id: string; content: string; tags?: string[] };
type Answer = { id: string; question_id: string; title: string; content: string; project_id: string | null };
type Project = { id: string; company: string; position: string };

export const documentSurface = "min-w-0 p-3 sm:p-6";
export const documentPaper = "mx-auto max-w-4xl";
export const questionTagStyle = "inline-flex max-w-full items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-sm text-foreground";

export const QuestionDocument = memo(function QuestionDocument({ questions, answers, projects, loading, error, onRetry, onEdit, scrollTarget }: {
  questions: Question[]; answers: Answer[]; projects: Project[]; loading: boolean; error: boolean;
  onRetry: () => void; onEdit: (id: string) => void; scrollTarget?: { id: string } | null;
}) {
  const tr = useLanguage();
  const questionElements = useRef(new Map<string, HTMLElement>());
  useEffect(() => {
    if (!loading && !error && scrollTarget) {
      questionElements.current.get(scrollTarget.id)?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    }
  }, [scrollTarget, loading, error, questions]);
  const answersByQuestion = useMemo(() => {
    const grouped = new Map<string, Answer[]>();
    for (const answer of answers) { const group = grouped.get(answer.question_id) || []; group.push(answer); grouped.set(answer.question_id, group); }
    return grouped;
  }, [answers]);
  const projectsById = useMemo(() => new Map(projects.map((project) => [project.id, project])), [projects]);
  if (loading) return <p role="status" className="p-6 text-sm text-muted-foreground">{tr("正在读取回答版本…", "Loading answer versions…")}</p>;
  if (error) return <div role="alert" className="p-6 text-sm">{tr("无法读取回答版本。", "Could not load answer versions.")} <button className="underline" onClick={onRetry}>{tr("重试", "Retry")}</button></div>;
  if (!questions.length) return <p className="p-6 text-sm text-muted-foreground">{tr("没有匹配的问题，可选择其他标签或新建问题。", "No matching questions. Select another tag or add a question.")}</p>;
  return <div className={documentSurface}>
    <div className={documentPaper}>
      {questions.map((question) => {
        const versions = answersByQuestion.get(question.id) || [];
        return <article key={question.id} ref={(element) => { if (element) questionElements.current.set(question.id, element); else questionElements.current.delete(question.id); }} className="mb-10 scroll-mt-4 last:mb-0">
          <div className="flex items-start justify-between gap-3"><div role="heading" aria-level={2} className="nextround-rich-text min-w-0 whitespace-pre-wrap text-xl font-semibold leading-relaxed tracking-tight [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6"><ReactMarkdown remarkPlugins={[remarkGfm]}>{question.content}</ReactMarkdown></div><button className={`${buttonVariants({ variant: "ghost", size: "sm" })} shrink-0`} onClick={() => onEdit(question.id)}>{tr("编辑问题", "Edit question")}</button></div>
          {(question.tags || []).length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{(question.tags || []).map((tag) => <span key={tag} className={questionTagStyle}>#{tag}</span>)}</div>}
          {versions.length ? <div className="mt-4 space-y-6">{versions.map((version) => {
            const project = version.project_id ? projectsById.get(version.project_id) : undefined;
            return <section key={version.id} aria-label={tr(`回答版本：${version.title}`, `Answer version: ${version.title}`)}>
              <div className="mb-2 flex flex-wrap gap-1.5 text-xs text-muted-foreground"><span className="rounded-full bg-muted px-2.5 py-1 font-medium">{version.title === "基础版" && !version.project_id ? tr("基础版", "Base version") : version.title}</span>{(version.project_id || version.title !== "基础版") && <span className="rounded-full border border-border px-2.5 py-1">{version.project_id ? project ? `${project.company} · ${project.position}` : tr("关联岗位", "Linked role") : tr("基础版", "Base version")}</span>}</div>
              <div className="nextround-rich-text space-y-3 break-words text-[15px] leading-7 text-foreground/90 [&_p]:whitespace-pre-wrap [&_p]:mb-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6 [&_li]:mb-2 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-3 [&_a]:underline">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{version.content}</ReactMarkdown>
              </div>
            </section>;
          })}</div> : <p className="mt-4 text-sm text-muted-foreground">{tr("暂无回答，点击“编辑问题”添加。", "No answer yet. Select Edit question to add one.")}</p>}
        </article>;
      })}
    </div>
  </div>;
});
