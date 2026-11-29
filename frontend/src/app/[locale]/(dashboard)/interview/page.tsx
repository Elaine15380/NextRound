"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  ArrowLeft,
  BookOpen,
  BriefcaseBusiness,
  LayoutDashboard,
  GripVertical,
  Plus,
  Pencil,
  Sparkles,
  UserRound,
} from "lucide-react";
import { QuestionDocument, documentPaper, documentSurface, questionTagStyle } from "@/components/dashboard/question-document";
import { QuestionLibraryTools } from "@/components/dashboard/question-library-tools";
import { buttonVariants } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { apiClient } from "@/lib/api-client";
import { ANSWER_DRAFT_KEY, ANSWER_OPTIMIZATION_KEY, type AnswerOptimization } from "@/lib/answer-optimization-chat";
import { useOutlineDragScroll } from "@/lib/outline-drag-scroll";

const AnswerEditor = dynamic(() => import("@/components/dashboard/answer-editor"), { ssr: false, loading: () => <p role="status" className="text-sm text-muted-foreground">正在加载编辑器…</p> });
const InterviewClueSearch = dynamic(() => import("@/components/dashboard/interview-clue-search").then((module) => module.InterviewClueSearch));
const JobDescriptionField = dynamic(() => import("@/components/dashboard/job-description-field").then((module) => module.JobDescriptionField));
const JobDescription = dynamic(() => import("@/components/dashboard/job-description").then((module) => module.JobDescription));
const InterviewRecord = dynamic(() => import("@/components/dashboard/interview-record").then((module) => module.InterviewRecord));
const ResumeLibrary = dynamic(() => import("@/components/dashboard/resume-library").then((module) => module.ResumeLibrary));

type Project = { id: string; company: string; position: string; job_description: string; jd_ocr_pending?: boolean };
type Resume = { id: string; title: string; project_id: string | null; project_ids: string[] };
type Question = { id: string; content: string; category: string; source: string; tags?: string[] };
type Answer = {
  id: string;
  question_id: string;
  title: string;
  content: string;
  project_id: string | null;
};
type Pair = { question: string; answer: string; source_excerpt: string; uncertainty: string };
type Review = {
  summary: string;
  strengths: string[];
  improvements: { pair_index: number; observation: string; suggestion: string }[];
  missing_information: string[];
};
type Session = {
  id: string;
  title: string;
  raw_transcript: string;
  revision: number;
  draft_pairs: Pair[] | null;
  draft_pending?: boolean;
  confirmed_pairs: Pair[] | null;
  review_result: Review | null;
};
type QuestionSource = { url: string; title: string; evidence: string };
type View = "home" | "projects" | "questions" | "facts";
const input =
  "border-input placeholder:text-muted-foreground focus-visible:ring-ring w-full rounded-md border bg-transparent px-3 py-2 text-sm shadow-sm transition-colors focus-visible:ring-1 focus-visible:outline-none";
const primary = buttonVariants();
const secondary = buttonVariants({ variant: "outline" });
const card = "border-border bg-card rounded-xl border p-4 sm:p-5";
const UNTAGGED = "\u0000untagged";

async function all<T>(path: string, pageSize = 100): Promise<T[]> {
  const result: T[] = [];
  for (let skip = 0; ; skip += pageSize) {
    const page = await apiClient.get<T[]>(
      `${path}${path.includes("?") ? "&" : "?"}skip=${skip}&limit=${pageSize}`,
    );
    result.push(...page);
    if (page.length < pageSize) return result;
  }
}

export default function InterviewPage() {
  const [view, setView] = useState<View>("home");
  const [projects, setProjects] = useState<Project[]>([]);
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [newProjectResume, setNewProjectResume] = useState("");
  const [resumesLoading, setResumesLoading] = useState(false);
  const [resumesError, setResumesError] = useState(false);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [answersLoading, setAnswersLoading] = useState(false);
  const [answersFailed, setAnswersFailed] = useState(false);
  const [versionSettingsOpen, setVersionSettingsOpen] = useState(false);
  const [libraryAnswers, setLibraryAnswers] = useState<Answer[]>([]);
  const [libraryAnswersLoading, setLibraryAnswersLoading] = useState(false);
  const [libraryAnswersError, setLibraryAnswersError] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState(false);
  const [readingQuestionId, setReadingQuestionId] = useState("");
  const [readingTarget, setReadingTarget] = useState<{ id: string } | null>(null);
  const [projectAnswers, setProjectAnswers] = useState<Answer[]>([]);
  const [projectAnswersLoading, setProjectAnswersLoading] = useState(false);
  const [projectAnswersError, setProjectAnswersError] = useState(false);
  const [questionSources, setQuestionSources] = useState<QuestionSource[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [projectId, setProjectId] = useState("");
  const [recordDirty, setRecordDirty] = useState(false);
  const [jdDirty, setJdDirty] = useState(false);
  const [jdImages, setJdImages] = useState<File[]>([]);
  const [creatingProject, setCreatingProject] = useState(false);
  const [questionId, setQuestionId] = useState("");
  const [projectTab, setProjectTab] = useState<"job" | "prepare" | "review">("job");
  const [company, setCompany] = useState("");
  const [position, setPosition] = useState("");
  const [jd, setJd] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [newQuestion, setNewQuestion] = useState("");
  const [newQuestionTags, setNewQuestionTags] = useState("");
  const [prepareTagMenuOpen, setPrepareTagMenuOpen] = useState(false);
  const [prepareTagIndex, setPrepareTagIndex] = useState(-1);
  const [filter, setFilter] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [collapsedTags, setCollapsedTags] = useState<string[]>([]);
  const [renamingTag, setRenamingTag] = useState("");
  const [renamedTag, setRenamedTag] = useState("");
  const [draggedQuestion, setDraggedQuestion] = useState("");
  const [draggedTag, setDraggedTag] = useState("");
  const [dropTarget, setDropTarget] = useState<{ kind: "tag" | "question"; key: string; position: "before" | "after" } | null>(null);
  const outlineRef = useRef<HTMLDivElement>(null);
  useOutlineDragScroll(Boolean(draggedTag || draggedQuestion), outlineRef);
  const [tagOrder, setTagOrder] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [managingTags, setManagingTags] = useState(false);
  const [tagSuggestionsOpen, setTagSuggestionsOpen] = useState(false);
  const [tagSuggestionIndex, setTagSuggestionIndex] = useState(-1);
  const [editingTitle, setEditingTitle] = useState(false);
  const [questionTitle, setQuestionTitle] = useState("");
  const [selectedAnswerId, setSelectedAnswerId] = useState("");
  const [draft, setDraft] = useState("");
  const [answerDirty, setAnswerDirty] = useState(false);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const [versionTitle, setVersionTitle] = useState("基础版");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [messageIsSuccess, setMessageIsSuccess] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [questionsReady, setQuestionsReady] = useState(false);
  const project = projects.find((p) => p.id === projectId);
  const question = questions.find((q) => q.id === questionId);
  const { tagsByParent, allTags } = useMemo(() => {
    const paths = [...new Set(questions.flatMap((q) => (q.tags || []).flatMap((tag) => {
      const segments = tag.split("/");
      return segments.map((_, index) => segments.slice(0, index + 1).join("/"));
    })))].filter(Boolean);
    const byParent = new Map<string, string[]>();
    for (const tag of paths) { const parent = tag.includes("/") ? tag.slice(0, tag.lastIndexOf("/")) : ""; const siblings = byParent.get(parent) || []; siblings.push(tag); byParent.set(parent, siblings); }
    const ranks = new Map(tagOrder.map((tag, index) => [tag, index]));
    for (const siblings of byParent.values()) siblings.sort((a, b) => (ranks.get(a) ?? Infinity) - (ranks.get(b) ?? Infinity) || a.localeCompare(b));
    const ordered: string[] = [];
    function append(parent: string) { for (const tag of byParent.get(parent) || []) { ordered.push(tag); append(tag); } }
    append("");
    return { tagsByParent: byParent, allTags: ordered };
  }, [questions, tagOrder]);
  const tagSuggestions = allTags.filter((tag) => !(question?.tags || []).includes(tag) && tag.toLocaleLowerCase().includes(tagInput.trim().replace(/^#+/, "").toLocaleLowerCase()));
  const prepareTagParts = newQuestionTags.split(/[,，]/);
  const selectedPrepareTags = prepareTagParts.slice(0, -1).map((tag) => tag.trim().replace(/^#+/, "")).filter(Boolean);
  const prepareTagQuery = (prepareTagParts.at(-1) || "").trim().replace(/^#+/, "");
  const prepareTagSuggestions = allTags.filter((tag) => !selectedPrepareTags.includes(tag) && tag.toLocaleLowerCase().includes(prepareTagQuery.toLocaleLowerCase()));
  const outlineQuestions = useMemo(() => questions.filter((q) => `${q.content} ${q.category} ${(q.tags || []).join(" ")}`.toLowerCase().includes(filter.toLowerCase())), [questions, filter]);
  const filteredQuestions = useMemo(() => outlineQuestions.filter((q) => !tagFilter || (tagFilter === UNTAGGED ? !(q.tags || []).length : (q.tags || []).some((tag) => tag === tagFilter || tag.startsWith(`${tagFilter}/`)))), [outlineQuestions, tagFilter]);
  const questionsByTag = useMemo(() => {
    const grouped = new Map<string, Question[]>();
    for (const item of outlineQuestions) for (const tag of new Set(item.tags || [])) { const group = grouped.get(tag) || []; group.push(item); grouped.set(tag, group); }
    return grouped;
  }, [outlineQuestions]);
  const questionIndex = filteredQuestions.findIndex((q) => q.id === questionId);

  useEffect(() => {
    if (view !== "questions") return;
    let active = true;
    void apiClient.get<{ paths: string[] }>("/interview/tags/order").then((result) => { if (active && Array.isArray(result.paths)) setTagOrder(result.paths); }).catch(() => { if (active) setError("无法读取标签顺序，请刷新后重试。"); });
    return () => { active = false; };
  }, [view]);


  useEffect(() => { setMessage(""); setError(""); }, [view]);
  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setError(""), 8000);
    return () => window.clearTimeout(timer);
  }, [error]);
  useEffect(() => {
    if (!message || !messageIsSuccess) return;
    const timer = window.setTimeout(() => setMessage(""), 5000);
    return () => window.clearTimeout(timer);
  }, [message, messageIsSuccess]);

  const refresh = useCallback(async () => {
    await Promise.all([
      all<Project>("/interview/projects").then(setProjects),
      all<Question>("/interview/questions", 500).then((items) => { setQuestions(items); setQuestionsReady(true); }),
    ]);
  }, []);
  const initialRefresh = useRef<Promise<void> | null>(null);
  const loadLibraryAnswers = useCallback(async () => {
    setLibraryAnswersLoading(true);
    setLibraryAnswersError(false);
    try { setLibraryAnswers(await all<Answer>("/interview/answers", 500)); }
    catch { setLibraryAnswersError(true); }
    finally { setLibraryAnswersLoading(false); }
  }, []);
  useEffect(() => {
    if (view === "questions") {
      void loadLibraryAnswers();
      void (initialRefresh.current || refresh()).catch(() => setError("无法刷新问题库，请稍后重试。"));
    }
  }, [view, loadLibraryAnswers, refresh]);
  useEffect(() => {
    const request = initialRefresh.current || refresh();
    initialRefresh.current = request;
    request
      .catch(() => setError("加载失败，请检查登录状态并重试。"))
      .finally(() => { if (initialRefresh.current === request) initialRefresh.current = null; setLoading(false); });
  }, [refresh]);
  useEffect(() => {
    function restoreLocation() {
      const params = new URLSearchParams(window.location.search);
      const requested = params.get("view");
      setView(
        requested === "projects" || requested === "questions" || requested === "facts"
          ? requested
          : "home",
      );
      setProjectId(params.get("project") || "");
      const restoredQuestion = params.get("question");
      if (requested === "questions" && restoredQuestion) { setQuestionId(restoredQuestion); setEditingQuestion(true); }
    }
    restoreLocation();
    window.addEventListener("popstate", restoreLocation);
    return () => window.removeEventListener("popstate", restoreLocation);
  }, []);
  useEffect(() => {
    let active = true;
    let restored = false;
    setAnswers([]);
    setQuestionSources([]);
    setDraft("");
    setSelectedAnswerId("");
    if (questionId) {
      try {
        const saved = JSON.parse(sessionStorage.getItem(`${ANSWER_DRAFT_KEY}:${questionId}`) || "null") as AnswerOptimization | null;
        if (saved?.questionId === questionId && saved.dirty) { restored = true; setDraft(saved.answer); setVersionTitle(saved.versionTitle); setSelectedAnswerId(saved.selectedAnswerId); setProjectId(saved.projectId); setAnswerDirty(true); }
      } catch { /* A missing or invalid local draft does not block the editor. */ }
    }
    if (questionId) {
      setAnswersLoading(true);
      setAnswersFailed(false);
      all<Answer>(`/interview/questions/${questionId}/answers`)
        .then((items) => {
          if (active) {
            setAnswers(items);
            if (!restored) {
              const base = items.find((item) => !item.project_id && item.title === "基础版");
              setSelectedAnswerId(base?.id || "");
              setDraft(base?.content || "");
              setVersionTitle("基础版");
              setProjectId("");
              setAnswerDirty(false);
            }
          }
        })
        .catch(() => {
          if (active) { setAnswersFailed(true); setError("无法读取回答版本。"); }
        }).finally(() => { if (active) setAnswersLoading(false); });
      apiClient
        .get<QuestionSource[]>(`/interview/questions/${questionId}/sources`)
        .then((items) => {
          if (active) setQuestionSources(items);
        })
        .catch(() => {
          if (active) setError("无法读取问题来源。");
        });
    }
    return () => {
      active = false;
    };
  }, [questionId]);
  useEffect(() => {
    let active = true;
    setSessions([]);
    setProjectAnswers([]);
    setResumes([]);
    setProjectAnswersError(false);
    setProjectAnswersLoading(Boolean(projectId && view === "projects"));
    setSuggestions([]);
    if (projectId && view === "projects") {
      all<Session>(`/interview/sessions?project_id=${projectId}`)
        .then((items) => {
          if (active) setSessions(items);
        })
        .catch(() => {
          if (active) setError("无法读取面试记录。");
        });
      all<Answer>(`/interview/projects/${projectId}/answers`)
        .then((items) => {
          if (active) setProjectAnswers(items);
        })
        .catch(() => {
          if (active) setProjectAnswersError(true);
        })
        .finally(() => {
          if (active) setProjectAnswersLoading(false);
        });
    }
    return () => {
      active = false;
    };
  }, [projectId, view]);

  useEffect(() => {
    if (view !== "projects" || !((projectId && projectTab === "prepare") || (!projectId && creatingProject))) return;
    let active = true;
    setResumesLoading(true); setResumesError(false);
    all<Resume>("/interview/resumes")
      .then((items) => { if (active) setResumes(items); })
      .catch(() => { if (active) setResumesError(true); })
      .finally(() => { if (active) setResumesLoading(false); });
    return () => { active = false; };
  }, [view, projectTab, projectId, creatingProject]);

  async function run(fn: () => Promise<void>, success?: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await fn();
      if (success) { setMessageIsSuccess(true); setMessage(success); }
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败，请重试。");
    } finally {
      setBusy(false);
    }
  }
  function navigate(next: View, selectedProject = projectId) {
    if (view === "questions" && next !== "questions" && editingQuestion && (answerDirty || (editingTitle && questionTitle !== question?.content)) && !window.confirm("当前问题或回答有未保存的修改，确定离开吗？")) return false;
    if (view === "projects" && (recordDirty || jdDirty) && (next !== "projects" || selectedProject !== projectId)) {
      if (!window.confirm("面试记录或岗位描述有未保存的修改，确定离开吗？")) return false;
      setRecordDirty(false);
      setJdDirty(false);
    }
    const params = new URLSearchParams(window.location.search);
    if (next === "home") params.delete("view");
    else params.set("view", next);
    if (selectedProject) params.set("project", selectedProject);
    else params.delete("project");
    const query = params.toString();
    window.history.pushState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    setView(next);
    return true;
  }
  function selectProjectContext(id: string) {
    setProjectId(id);
    const params = new URLSearchParams(window.location.search);
    if (id) params.set("project", id);
    else params.delete("project");
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
  }
  function openProject(id: string) {
    setCreatingProject(false);
    setProjectId(id);
    setProjectTab("job");
    navigate("projects", id);
  }
  const selectQuestion = useCallback((id: string, outlineTag?: string) => {
    if (id === questionId) {
      const base = answers.find((item) => !item.project_id && item.title === "基础版");
      setSelectedAnswerId(base?.id || ""); setDraft(base?.content || ""); setVersionTitle("基础版"); setProjectId(""); setAnswerDirty(false); setVersionSettingsOpen(false); setEditingQuestion(true); return;
    }
    if ((answerDirty || (editingTitle && questionTitle !== question?.content)) && !window.confirm("当前问题或回答有未保存的修改，确定切换问题吗？")) return;
    if (outlineTag !== undefined && !filteredQuestions.some((item) => item.id === id)) setTagFilter(outlineTag);
    setAnswerDirty(false);
    setVersionTitle("基础版");
    setQuestionId(id);
    const url = new URL(window.location.href);
    if (url.searchParams.has("question")) { url.searchParams.set("question", id); window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`); }
    setEditingQuestion(true);
    setVersionSettingsOpen(false);
    setTagInput("");
    setManagingTags(false);
    setTagSuggestionsOpen(false);
    setEditingTitle(false);
  }, [questionId, answerDirty, editingTitle, questionTitle, question?.content, filteredQuestions, answers]);
  function showDocument(nextTag = tagFilter) {
    if (editingQuestion && (answerDirty || (editingTitle && questionTitle !== question?.content)) && !window.confirm("当前问题或回答有未保存的修改，确定返回阅读视图吗？")) return;
    setAnswerDirty(false);
    setEditingTitle(false);
    setEditingQuestion(false);
    setReadingQuestionId("");
    setReadingTarget(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has("question")) { url.searchParams.delete("question"); window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`); }
    setTagFilter(nextTag);
  }
  function readOutlineQuestion(id: string, tag: string) {
    if (editingQuestion && (answerDirty || (editingTitle && questionTitle !== question?.content)) && !window.confirm("当前问题或回答有未保存的修改，确定返回阅读视图吗？")) return;
    setAnswerDirty(false);
    setEditingTitle(false);
    setEditingQuestion(false);
    if (!filteredQuestions.some((item) => item.id === id)) setTagFilter(tag);
    setReadingQuestionId(id);
    setReadingTarget({ id });
    const url = new URL(window.location.href);
    if (url.searchParams.has("question")) { url.searchParams.delete("question"); window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`); }
  }
  async function updateQuestionTags(item: Question, tags: string[]) {
    await run(async () => {
      const updated = await apiClient.patch<Question>(`/interview/questions/${item.id}`, { tags });
      setQuestions((items) => items.map((q) => q.id === item.id ? updated : q));
      setTagInput("");
      setTagSuggestionsOpen(false);
      setTagSuggestionIndex(-1);
    }, "标签已保存。");
  }
  async function renameTag(path: string) {
    const name = renamedTag.trim();
    if (!name || name.includes("/") || name.startsWith("#")) {
      setError("标签名称不能为空，且不能包含斜杠或以 # 开头。");
      return;
    }
    await run(async () => {
      const result = await apiClient.post<{ new_path: string }>("/interview/tags/rename", { old_path: path, new_name: name });
      await refresh();
      setTagFilter((current) => current === path || current.startsWith(`${path}/`) ? result.new_path + current.slice(path.length) : current);
      setCollapsedTags((current) => current.map((tag) => tag === path || tag.startsWith(`${path}/`) ? result.new_path + tag.slice(path.length) : tag));
      setTagOrder((current) => [...new Set(current.map((tag) => tag === path || tag.startsWith(`${path}/`) ? result.new_path + tag.slice(path.length) : tag))]);
      setRenamingTag("");
      setRenamedTag("");
    }, "标签已重命名。");
  }
  async function moveTag(source: string, target: string, position: "before" | "after") {
    const parent = source.includes("/") ? source.slice(0, source.lastIndexOf("/")) : "";
    const targetParent = target.includes("/") ? target.slice(0, target.lastIndexOf("/")) : "";
    if (source === target || parent !== targetParent) return;
    const siblings = [...(tagsByParent.get(parent) || [])];
    const sourceIndex = siblings.indexOf(source);
    if (sourceIndex < 0 || !siblings.includes(target)) return;
    siblings.splice(sourceIndex, 1);
    siblings.splice(siblings.indexOf(target) + (position === "after" ? 1 : 0), 0, source);
    await run(async () => { const result = await apiClient.post<{ paths: string[] }>("/interview/tags/reorder", { parent, paths: siblings }); setTagOrder(result.paths); }, "标签顺序已保存。");
  }
  async function moveQuestion(questionId: string, targetId: string, position: "before" | "after") {
    if (questionId === targetId) return;
    await run(async () => {
      await apiClient.post("/interview/questions/reorder", { question_id: questionId, target_id: targetId, position });
      await refresh();
    }, "问题顺序已保存。");
  }
  function openAnswerOptimization(item: Question) {
    const context: AnswerOptimization = { questionId: item.id, question: item.content, answer: draft, versionTitle, selectedAnswerId, projectId, company: project?.company || "", position: project?.position || "", jobDescription: project?.job_description || "", dirty: answerDirty };
    try {
      const data = JSON.stringify(context);
      sessionStorage.setItem(ANSWER_OPTIMIZATION_KEY, data);
      if (answerDirty) sessionStorage.setItem(`${ANSWER_DRAFT_KEY}:${item.id}`, data);
      else sessionStorage.removeItem(`${ANSWER_DRAFT_KEY}:${item.id}`);
      const url = new URL(window.location.href);
      url.searchParams.set("view", "questions");
      url.searchParams.set("question", item.id);
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      window.location.assign("/chat?optimize_answer=1");
    } catch {
      setError("无法暂存当前回答，请先保存版本后重试。");
    }
  }
  function outlineQuestion(q: Question, group: Question[], tag: string) {
    const groupIndex = group.findIndex((item) => item.id === q.id);
    const index = questions.findIndex((item) => item.id === q.id);
    const rowKey = `${tag}\u0001${q.id}`;
    const target = dropTarget?.kind === "question" && dropTarget.key === rowKey ? dropTarget.position : null;
    return <div key={q.id} className={`group/outline-row flex min-w-0 items-center rounded-md border-y-2 transition-colors duration-150 ${draggedQuestion === q.id ? "opacity-40" : ""} ${target === "before" ? "border-t-primary border-b-transparent bg-primary/5" : target === "after" ? "border-b-primary border-t-transparent bg-primary/5" : "border-transparent"}`} onDragOver={(event) => { if (draggedQuestion && draggedQuestion !== q.id) { event.preventDefault(); const sourceIndex = questions.findIndex((item) => item.id === draggedQuestion); const position = sourceIndex < index ? "after" : "before"; setDropTarget((current) => current?.kind === "question" && current.key === rowKey && current.position === position ? current : { kind: "question", key: rowKey, position }); } }} onDrop={(event) => { event.preventDefault(); const source = draggedQuestion; setDraggedQuestion(""); setDropTarget(null); const sourceIndex = questions.findIndex((item) => item.id === source); if (sourceIndex >= 0) void moveQuestion(source, q.id, sourceIndex < index ? "after" : "before"); }}>
      <button type="button" draggable={!busy} disabled={busy} aria-label={`调整问题顺序：${q.content}`} title="拖动调整顺序" className="cursor-grab touch-none p-1 text-muted-foreground transition-opacity [@media(hover:hover)]:opacity-0 group-hover/outline-row:opacity-100 focus-visible:opacity-100 active:cursor-grabbing" onDragStart={(event) => { setDraggedQuestion(q.id); setDropTarget(null); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", q.id); }} onDragEnd={() => { setDraggedQuestion(""); setDropTarget(null); }} onKeyDown={(event) => { if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return; event.preventDefault(); const up = event.key === "ArrowUp"; const target = group[groupIndex + (up ? -1 : 1)]; if (target) void moveQuestion(q.id, target.id, up ? "before" : "after"); }}><GripVertical size={15} /></button>
      <button type="button" onClick={() => readOutlineQuestion(q.id, tag)} title={q.content} aria-pressed={editingQuestion ? questionId === q.id : readingQuestionId === q.id} className={`min-w-0 flex-1 truncate rounded-md px-2 py-1 text-left text-xs text-muted-foreground ${(editingQuestion ? questionId === q.id : readingQuestionId === q.id) ? "bg-foreground/5 font-medium text-foreground" : "hover:bg-accent"}`}>{q.content}</button>
    </div>;
  }
  async function addQuestion(content: string, source = "用户添加") {
    const saved = await apiClient.post<Question>("/interview/questions", {
      content,
      category: "通用",
      tags: [...new Set(newQuestionTags.split(/[,，\n]/).map((tag) => tag.trim().replace(/^#+/, "").trim()).filter(Boolean))],
      source,
    });
    await refresh();
    setQuestionId(saved.id);
    setEditingQuestion(true);
    setNewQuestion("");
    setNewQuestionTags("");
    navigate("questions");
  }
  function selectPrepareTag(tag: string) {
    const previous = newQuestionTags.split(/[,，]/).slice(0, -1).map((value) => value.trim().replace(/^#+/, "")).filter(Boolean);
    setNewQuestionTags(`${[...new Set([...previous, tag])].join(", ")}, `);
    setPrepareTagMenuOpen(false);
    setPrepareTagIndex(-1);
  }
  const nav = [
    { id: "home" as View, label: "工作台", icon: LayoutDashboard },
    { id: "projects" as View, label: "面试记录", icon: BriefcaseBusiness },
    { id: "questions" as View, label: "问题库", icon: BookOpen },
    { id: "facts" as View, label: "我的简历", icon: UserRound },
  ];
  return (
    <div className="mx-auto -mt-2 w-full max-w-[1440px] pb-12 sm:-mt-6">
      <div className="border-border mb-4 border-b">
        <nav className="-mb-px flex gap-0.5 overflow-x-auto" aria-label="面试工作台导航">
          {nav.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => navigate(id)}
              aria-current={view === id ? "page" : undefined}
              className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${view === id ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </nav>
      </div>
      <div className="min-w-0 flex-1 space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
          >
            <div className="flex items-start justify-between gap-3">
              <span>{error}</span>
              <button type="button" className="shrink-0 underline" aria-label="关闭错误提示" onClick={() => setError("")}>关闭</button>
            </div>
          </div>
        )}
        {message && (
          <div
            role="status"
            className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <span>{message}</span>
              <button type="button" className="shrink-0 underline" aria-label="关闭提示" onClick={() => setMessage("")}>关闭</button>
            </div>
          </div>
        )}
        {loading && !(view === "questions" && questionsReady) && (
          <p role="status" className="text-muted-foreground text-sm">
            正在加载工作空间…
          </p>
        )}
        {(!loading || (view === "questions" && questionsReady)) && (
          <>
            {view === "home" && (
              <>
                <header className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-foreground text-lg font-semibold">准备概览</h2>
                    <p className="text-muted-foreground mt-1 text-sm">
                      从一个岗位开始，继续准备或查看复盘。
                    </p>
                  </div>
                  <button
                    className={primary}
                    onClick={() => {
                      setProjectId("");
                      setCreatingProject(true);
                      navigate("projects", "");
                    }}
                  >
                    <Plus size={16} />
                    新建面试项目
                  </button>
                </header>
                <section className={card}>
                  <div className="mb-4 flex items-center justify-between">
                    <div>
                      <h2 className="font-semibold">最近的面试项目</h2>
                      <p className="text-xs text-muted-foreground">围绕目标岗位整理准备内容</p>
                    </div>
                    <button
                      className="text-sm text-foreground"
                      onClick={() => navigate("projects")}
                    >
                      查看全部 →
                    </button>
                  </div>
                  {projects.length ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {projects.slice(0, 2).map((p) => (
                        <button
                          key={p.id}
                          onClick={() => openProject(p.id)}
                          className="rounded-lg border border-border p-3 text-left hover:border-foreground/30"
                        >
                          <span className="mb-2 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-foreground/5 font-bold text-foreground">
                            {p.company.slice(0, 1)}
                          </span>
                          <p className="font-semibold">{p.position}</p>
                          <p className="mt-1 text-sm text-muted-foreground">{p.company}</p>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-lg border border-dashed border-border p-5 text-sm text-muted-foreground">
                      还没有面试项目。添加公司和岗位 JD，开始准备。
                    </p>
                  )}
                </section>
                <div className="grid gap-4 md:grid-cols-2">
                  <section className={card}>
                    <h2 className="font-semibold">最近的问题</h2>
                    {questions.length ? (
                      questions.slice(0, 3).map((q) => (
                        <button
                          key={q.id}
                          className="block w-full border-b border-border py-2 text-left text-sm last:border-0"
                          onClick={() => {
                            setQuestionId(q.id);
                            setEditingQuestion(true);
                            navigate("questions");
                          }}
                        >
                          {q.content}
                          <span className="ml-2 text-xs text-muted-foreground">{q.category}</span>
                        </button>
                      ))
                    ) : (
                      <p className="mt-3 text-sm text-muted-foreground">还没有保存的问题。</p>
                    )}
                  </section>
                  <section className={card}>
                    <h2 className="font-semibold">我的简历</h2>
                    <p className="mt-2 text-sm text-muted-foreground">
                      查看不同版本的简历及关联岗位。
                    </p>
                    <button
                      className="mt-4 text-sm text-foreground"
                      onClick={() => navigate("facts")}
                    >
                      管理简历 →
                    </button>
                  </section>
                </div>
              </>
            )}
            {view === "facts" && (
              <>
                <ResumeLibrary projects={projects} />
              </>
            )}
            {view === "projects" && (
              <>
                {projectId && !project && (
                  <div className="flex justify-end">
                    <button
                      className={secondary}
                      onClick={() => {
                        if (!navigate("projects", "")) return;
                        setRecordDirty(false);
                        setProjectId("");
                      }}
                    >
                      返回项目列表
                    </button>
                  </div>
                )}
                {!project ? (
                  <>
                    <section className={card}>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <h2 className="font-semibold">我的面试</h2>
                        <button className={primary} aria-expanded={creatingProject} aria-controls="create-interview-project" onClick={() => setCreatingProject((open) => !open)}>
                          <Plus size={16} />
                          {creatingProject ? "收起新建表单" : "新建面试项目"}
                        </button>
                      </div>
                      {projects.length ? (
                        <div className="mt-4 grid gap-3 sm:grid-cols-2">
                          {projects.map((p) => (
                            <button
                              className="rounded-lg border border-border p-3 text-left hover:border-foreground/30"
                              key={p.id}
                              onClick={() => openProject(p.id)}
                            >
                              <p className="font-semibold">{p.position}</p>
                              <p className="text-sm text-muted-foreground">{p.company}</p>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-3 text-sm text-muted-foreground">还没有面试项目。</p>
                      )}
                    </section>
                    {creatingProject && <section id="create-interview-project" className={card}>
                      <h2 className="font-semibold">新建面试项目</h2>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <label className="text-sm">
                          公司
                          <input
                            className={`${input} mt-1`}
                            maxLength={255}
                            value={company}
                            onChange={(e) => setCompany(e.target.value)}
                          />
                        </label>
                        <label className="text-sm">
                          岗位
                          <input
                            className={`${input} mt-1`}
                            maxLength={255}
                            value={position}
                            onChange={(e) => setPosition(e.target.value)}
                          />
                        </label>
                      </div>
                      <label className="mt-3 block text-sm">关联简历（可选）
                        <select className={`${input} mt-1`} value={newProjectResume} disabled={resumesLoading || resumesError} onChange={(e) => setNewProjectResume(e.target.value)}>
                          <option value="">暂不关联</option>
                          {resumes.map((resume) => <option key={resume.id} value={resume.id}>{resume.title}</option>)}
                        </select>
                      </label>
                      {resumesLoading && <p className="mt-1 text-xs text-muted-foreground">正在加载简历…</p>}
                      {resumesError && <p role="alert" className="mt-1 text-sm text-destructive">简历列表加载失败，请收起并重新打开表单重试。</p>}
                      <JobDescriptionField value={jd} onChange={setJd} images={jdImages} onImagesChange={setJdImages} disabled={busy} />
                      <button
                        className={`${primary} mt-3`}
                        disabled={busy || !company.trim() || !position.trim() || (!jd.trim() && !jdImages.length)}
                        onClick={() =>
                          run(async () => {
                            let item: Project;
                            if (jdImages.length) {
                              const form = new FormData();
                              form.set("company", company); form.set("position", position); form.set("job_description", jd);
                              if (newProjectResume) form.set("resume_id", newProjectResume);
                              jdImages.forEach((image) => form.append("files", image));
                              item = await apiClient.post<Project>("/interview/projects/with-images", form);
                            } else {
                              item = await apiClient.post<Project>("/interview/projects", { company, position, job_description: jd, resume_id: newProjectResume || null });
                            }
                            setProjects((items) => [item, ...items.filter((p) => p.id !== item.id)]);
                            if (item.jd_ocr_pending) setError("项目和图片已保存，但部分图片文字识别失败；使用岗位信息时会重试。");
                            setCompany("");
                            setPosition("");
                            setJd("");
                            setJdImages([]);
                            setNewProjectResume("");
                            setCreatingProject(false);
                            setProjectId(item.id);
                            navigate("projects", item.id);
                          }, "项目已创建。")
                        }
                      >
                        保存岗位
                      </button>
                    </section>}
                  </>
                ) : (
                  <>
                    <div className={card}>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-foreground/5 text-lg font-bold text-foreground">
                            {project.company.slice(0, 1)}
                          </span>
                          <div className="min-w-0">
                            <h2 className="text-lg font-semibold">{project.position}</h2>
                            <p className="text-sm text-muted-foreground">{project.company}</p>
                          </div>
                        </div>
                        <button className={secondary} onClick={() => {
                          if (!navigate("projects", "")) return;
                          setRecordDirty(false);
                          setProjectId("");
                        }}>返回项目列表</button>
                      </div>
                      <nav className="mt-5 flex gap-5 border-b border-border">
                        {(
                          [
                            { id: "job", name: "面试记录" },
                            { id: "prepare", name: "准备问题" },
                            { id: "review", name: "面试复盘" },
                          ] as const
                        ).map((tab) => (
                          <button
                            key={tab.id}
                            className={`border-b-2 pb-3 text-sm ${projectTab === tab.id ? "border-brand font-semibold text-foreground" : "border-transparent text-muted-foreground"}`}
                            onClick={() => { if (tab.id !== projectTab && (recordDirty || jdDirty) && !window.confirm("面试记录或岗位描述有未保存的修改，确定离开吗？")) return; setRecordDirty(false); setJdDirty(false); setProjectTab(tab.id); }}
                          >
                            {tab.name}
                          </button>
                        ))}
                      </nav>
                      {projectTab === "job" && <div>
                        <JobDescription key={`jd-${project.id}`} project={project} onDirtyChange={setJdDirty} onSaved={(updated) => setProjects((items) => items.map((item) => item.id === updated.id ? updated : item))} />
                        <InterviewRecord mode="record" key={project.id} projectId={project.id} sessions={sessions} onDirtyChange={setRecordDirty} onOpenReview={() => setProjectTab("review")} />
                      </div>}
                      {projectTab === "prepare" && (
                        <div className="space-y-4 pt-5">
                          <div><h3 className="font-semibold">准备面试问题</h3><p className="mt-1 text-sm text-muted-foreground">按岗位生成问题，或检索面经并查看来源。</p></div>
                          <details className="border-border rounded-lg border p-4">
                            <summary className="cursor-pointer font-semibold">已关联的回答（{projectAnswers.length} 个版本）</summary>
                            {projectAnswersLoading ? (
                              <p className="text-muted-foreground mt-2 text-sm">
                                正在加载岗位回答…
                              </p>
                            ) : projectAnswersError ? (
                              <p role="alert" className="text-destructive mt-2 text-sm">
                                无法读取岗位回答，请稍后重试。
                              </p>
                            ) : projectAnswers.length ? (
                              [...new Set(projectAnswers.map((a) => a.question_id))].map((id) => {
                                const related = questions.find((q) => q.id === id);
                                return (
                                  related && (
                                    <button
                                      key={id}
                                      className="border-border hover:bg-accent/50 mt-3 flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left text-sm"
                                      onClick={() => {
                                        setQuestionId(id);
                                        setEditingQuestion(true);
                                        navigate("questions");
                                      }}
                                    >
                                      <span>{related.content}</span>
                                      <span className="text-muted-foreground shrink-0 text-xs">
                                        {projectAnswers.filter((a) => a.question_id === id).length}{" "}
                                        个版本 →
                                      </span>
                                    </button>
                                  )
                                );
                              })
                            ) : (
                              <p className="text-muted-foreground mt-2 text-sm">
                                还没有关联到这个岗位的回答。保存回答版本时选择该岗位即可在这里查看。
                              </p>
                            )}
                          </details>
                          <div className="space-y-4 rounded-lg border border-border p-4">
                          <h4 className="font-semibold">1. 获取准备问题</h4>
                          {resumesLoading ? <p className="text-sm text-muted-foreground">正在读取关联简历…</p> : resumesError ? <p role="alert" className="text-sm text-destructive">无法读取关联简历，请重新打开准备问题重试。</p> : <p className="text-sm text-muted-foreground">{resumes.find((resume) => (resume.project_ids || []).includes(projectId)) ? `已关联简历：${resumes.find((resume) => (resume.project_ids || []).includes(projectId))?.title}` : "当前项目未关联简历，可在“我的简历”中关联。"}</p>}
                          <p className="text-xs text-muted-foreground">
                            生成问题会调用模型，可能产生费用。检索面经只通过搜索引擎查找线索。
                          </p>
                          <div className="flex flex-wrap gap-2">
                            <button
                              className={primary}
                              disabled={busy || resumesLoading || resumesError}
                              onClick={() =>
                                run(async () => {
                                  const result = await apiClient.post<{ questions: string[] }>(
                                    `/interview/projects/${project.id}/suggest-questions`,
                                    { fact_ids: [] },
                                  );
                                  setSuggestions(result.questions);
                                })
                              }
                            >
                              <Sparkles size={15} />
                              根据岗位生成问题
                            </button>
                            <InterviewClueSearch key={project.id} projectId={project.id} disabled={busy} />
                          </div>
                          </div>
                          {suggestions.length > 0 && <h4 className="font-semibold">2. 查看候选问题</h4>}
                          {suggestions.map((s, index) => (
                            <div
                              key={index}
                              className="flex items-center gap-2 border-t border-border pt-3 text-sm"
                            >
                              <span className="flex-1">{s}</span>
                              <button
                                className={secondary}
                                onClick={() => {
                                  setNewQuestion(s);
                                  setNewQuestionTags("岗位准备");
                                }}
                              >
                                选用
                              </button>
                            </div>
                          ))}
                          <div className="space-y-3 rounded-lg border border-border p-4">
                          <h4 className="font-semibold">{suggestions.length ? "3" : "2"}. 编辑并加入问题库</h4>
                          <label className="block text-sm">
                            手动添加或编辑问题
                            <textarea
                              className={`${input} mt-1`}
                              rows={2}
                              value={newQuestion}
                              onChange={(e) => setNewQuestion(e.target.value)}
                              maxLength={5000}
                            />
                          </label>
                          <div className="relative text-sm" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setPrepareTagMenuOpen(false); }}>
                            <label htmlFor="prepare-question-tags">标签（可选，多个标签用逗号分隔）</label>
                            <div className="mt-1 flex items-center rounded-md border border-input bg-background"><input id="prepare-question-tags" role="combobox" aria-expanded={prepareTagMenuOpen} aria-controls="prepare-tag-suggestions" aria-autocomplete="list" aria-activedescendant={prepareTagMenuOpen && prepareTagIndex >= 0 ? `prepare-tag-option-${prepareTagIndex}` : undefined} className="min-w-0 flex-1 bg-transparent px-3 py-2 outline-none" value={newQuestionTags} onFocus={() => setPrepareTagMenuOpen(true)} onChange={(e) => { setNewQuestionTags(e.target.value); setPrepareTagMenuOpen(true); setPrepareTagIndex(-1); }} onKeyDown={(e) => { if (e.key === "ArrowDown" && prepareTagSuggestions.length) { e.preventDefault(); setPrepareTagMenuOpen(true); setPrepareTagIndex((index) => Math.min(index + 1, prepareTagSuggestions.length - 1)); } else if (e.key === "ArrowUp" && prepareTagSuggestions.length) { e.preventDefault(); setPrepareTagIndex((index) => Math.max(index - 1, 0)); } else if (e.key === "Escape") { setPrepareTagMenuOpen(false); setPrepareTagIndex(-1); } else if (e.key === "Enter") { e.preventDefault(); const tag = prepareTagMenuOpen && prepareTagIndex >= 0 ? prepareTagSuggestions[prepareTagIndex] : prepareTagQuery; if (tag) selectPrepareTag(tag); } }} placeholder="输入或选择标签，多个标签用逗号分隔" /><button type="button" aria-label="展开已有问题标签" className="px-3 text-muted-foreground" onMouseDown={(e) => e.preventDefault()} onClick={() => { setPrepareTagMenuOpen((open) => !open); setPrepareTagIndex(-1); }}>▾</button></div>
                            {prepareTagMenuOpen && <div id="prepare-tag-suggestions" role="listbox" aria-label="已有问题标签" className="absolute left-0 top-full z-20 mt-1 max-h-48 w-full overflow-y-auto rounded-md border border-border bg-popover p-1 text-xs shadow-lg">{prepareTagSuggestions.length ? prepareTagSuggestions.map((tag, index) => <button key={tag} id={`prepare-tag-option-${index}`} type="button" role="option" aria-selected={index === prepareTagIndex} className={`block w-full rounded px-2 py-1.5 text-left break-all hover:bg-muted ${index === prepareTagIndex ? "bg-muted" : ""}`} onMouseDown={(e) => e.preventDefault()} onClick={() => selectPrepareTag(tag)}>#{tag}</button>) : <p className="px-2 py-1.5 text-muted-foreground">没有匹配的已有标签，可输入新标签。</p>}</div>}
                          </div>
                          <button
                            className={secondary}
                            disabled={busy || !newQuestion.trim()}
                            onClick={() => run(() => addQuestion(newQuestion), "问题已保存。")}
                          >
                            确认并加入问题库
                          </button>
                          </div>
                        </div>
                      )}
                      {projectTab === "review" && (
                        <InterviewRecord mode="rounds" key={`rounds-${project.id}`} projectId={project.id} sessions={sessions} onDirtyChange={setRecordDirty} onOpenReview={(id) => window.location.assign(`/chat?review_session=${encodeURIComponent(id)}`)} onSessionChange={(updated) => setSessions((items) => [updated as Session, ...items.filter((item) => item.id !== updated.id)])} />
                      )}
                    </div>
                  </>
                )}
              </>
            )}
            {view === "questions" && (
              <>
                <QuestionLibraryTools onChanged={async () => { await refresh(); await loadLibraryAnswers(); }} search={<input className={`${input} sm:max-w-72 sm:flex-1`} placeholder="搜索问题或标签" aria-label="搜索问题" value={filter} onChange={(e) => setFilter(e.target.value)} />} />
                <section className="grid md:grid-cols-[280px_1fr]">
                  <div className="min-h-0 rounded-xl border border-border bg-card p-4 sm:p-5 md:sticky md:top-0 md:self-start">
                    <div ref={outlineRef} aria-label="问题大纲" tabIndex={0} data-lenis-prevent onWheel={(event) => event.stopPropagation()} className="min-h-0" style={{ maxHeight: "max(12rem, calc(100dvh - 14rem))", overflowY: "auto", overscrollBehavior: "contain" }}>
                      <button className={`block w-full rounded-md px-2 py-1 text-left text-sm font-semibold ${!tagFilter && !readingQuestionId ? "bg-foreground/10" : "hover:bg-muted"}`} aria-pressed={!tagFilter && !readingQuestionId} onClick={() => showDocument("")}>全部</button>
                      {allTags.filter((tag) => !collapsedTags.some((parent) => tag.startsWith(`${parent}/`))).map((tag) => {
                        const directQuestions = questionsByTag.get(tag) || [];
                        const expandable = (tagsByParent.get(tag)?.length || 0) > 0 || directQuestions.length > 0;
                        const collapsed = collapsedTags.includes(tag);
                        const parent = tag.includes("/") ? tag.slice(0, tag.lastIndexOf("/")) : "";
                        const tagTypography = parent ? "text-[15px] font-medium" : "text-base font-semibold";
                        const siblings = tagsByParent.get(parent) || [];
                        const index = siblings.indexOf(tag);
                        const target = dropTarget?.kind === "tag" && dropTarget.key === tag ? dropTarget.position : null;
                        return <div key={tag} style={{ paddingLeft: `${(tag.split("/").length - 1) * 20}px` }}>
                          <div className={`group/outline-row flex min-w-0 items-center gap-1 rounded-md border-y-2 transition-colors duration-150 ${draggedTag === tag ? "opacity-40" : ""} ${target === "before" ? "border-t-primary border-b-transparent bg-primary/5" : target === "after" ? "border-b-primary border-t-transparent bg-primary/5" : "border-transparent"}`} onDragOver={(event) => { const sourceParent = draggedTag.includes("/") ? draggedTag.slice(0, draggedTag.lastIndexOf("/")) : ""; if (draggedTag && draggedTag !== tag && sourceParent === parent) { event.preventDefault(); event.stopPropagation(); const position = siblings.indexOf(draggedTag) < index ? "after" : "before"; setDropTarget((current) => current?.kind === "tag" && current.key === tag && current.position === position ? current : { kind: "tag", key: tag, position }); } }} onDrop={(event) => { event.preventDefault(); event.stopPropagation(); const source = draggedTag; setDraggedTag(""); setDropTarget(null); const sourceIndex = siblings.indexOf(source); if (sourceIndex >= 0) void moveTag(source, tag, sourceIndex < index ? "after" : "before"); }}>
                            {expandable ? <button type="button" className="flex h-7 w-6 shrink-0 items-center justify-center rounded text-base leading-none text-muted-foreground hover:bg-muted" aria-label={`${collapsed ? "展开" : "收起"}标签 ${tag}`} aria-expanded={!collapsed} onClick={() => setCollapsedTags((current) => collapsed ? current.filter((item) => item !== tag) : [...current, tag])}>{collapsed ? "▸" : "▾"}</button> : <span className="w-6 shrink-0" />}
                            {siblings.length > 1 ? <button type="button" draggable={!busy} disabled={busy} aria-label={`调整标签顺序：${tag}`} title="拖动调整同级标签顺序" className="flex w-[18px] shrink-0 cursor-grab justify-center text-muted-foreground transition-opacity [@media(hover:hover)]:opacity-0 group-hover/outline-row:opacity-100 focus-visible:opacity-100 active:cursor-grabbing" onDragStart={(event) => { event.stopPropagation(); setDraggedTag(tag); setDropTarget(null); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", tag); }} onDragEnd={() => { setDraggedTag(""); setDropTarget(null); }} onKeyDown={(event) => { if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return; event.preventDefault(); const up = event.key === "ArrowUp"; const target = siblings[index + (up ? -1 : 1)]; if (target) void moveTag(tag, target, up ? "before" : "after"); }}><GripVertical size={14} /></button> : <span className="w-[18px] shrink-0" />}
                            {renamingTag === tag ? <input autoFocus aria-label={`标签 ${tag} 的新名称`} className={`${input} min-w-0 flex-1 ${tagTypography}`} value={renamedTag} maxLength={50} onChange={(e) => setRenamedTag(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void renameTag(tag); } else if (e.key === "Escape") { e.preventDefault(); setRenamingTag(""); } }} /> : <button type="button" aria-label={`#${tag}`} aria-pressed={tagFilter === tag && !readingQuestionId} title={`#${tag}（双击重命名）`} className={`min-w-0 flex-1 truncate rounded-md px-1 py-1 text-left ${tagTypography} ${tagFilter === tag && !readingQuestionId ? "bg-foreground/10" : "hover:bg-muted"}`} onClick={() => showDocument(tag)} onDoubleClick={() => { setRenamingTag(tag); setRenamedTag(tag.split("/").at(-1) || ""); }}>#{tag.split("/").at(-1)}</button>}
                          </div>
                          {renamingTag === tag && <p className="pl-6 text-xs text-muted-foreground">Enter 保存，Esc 取消；下级同步更名，同名标签合并。</p>}
                          {!collapsed && directQuestions.length > 0 && <div className="pl-6">{directQuestions.map((q) => outlineQuestion(q, directQuestions, tag))}</div>}
                        </div>;
                      })}
                      {outlineQuestions.some((q) => !(q.tags || []).length) && (() => {
                        const untagged = outlineQuestions.filter((q) => !(q.tags || []).length);
                        const collapsed = collapsedTags.includes(UNTAGGED);
                        return <div><div className="flex items-center gap-1"><button type="button" className="flex h-7 w-6 shrink-0 items-center justify-center rounded text-base leading-none text-muted-foreground hover:bg-muted" aria-label={`${collapsed ? "展开" : "收起"}未分类`} aria-expanded={!collapsed} onClick={() => setCollapsedTags((current) => collapsed ? current.filter((item) => item !== UNTAGGED) : [...current, UNTAGGED])}>{collapsed ? "▸" : "▾"}</button><button type="button" aria-pressed={tagFilter === UNTAGGED} className={`min-w-0 flex-1 rounded-md px-1 py-1 text-left text-sm font-semibold ${tagFilter === UNTAGGED ? "bg-foreground/10 font-semibold" : "hover:bg-muted"}`} onClick={() => showDocument(UNTAGGED)}>未分类</button></div>{!collapsed && <div className="pl-6">{untagged.map((q) => outlineQuestion(q, untagged, UNTAGGED))}</div>}</div>;
                      })()}
                    </div>
                    {!questions.length && (
                      <p className="py-3 text-sm text-muted-foreground">
                        还没有问题，可以新建或导入。
                      </p>
                    )}
                  </div>
                  {!editingQuestion ? (
                    <QuestionDocument questions={filteredQuestions} answers={libraryAnswers} projects={projects} loading={libraryAnswersLoading} error={libraryAnswersError} onRetry={loadLibraryAnswers} onEdit={selectQuestion} scrollTarget={readingTarget} />
                  ) : <div className={documentSurface} onTouchStart={(e) => {
                    const target = e.target as HTMLElement;
                    if (target.closest("textarea, input, select, button, a")) return;
                    const touch = e.touches[0];
                    if (touch) touchStart.current = { x: touch.clientX, y: touch.clientY };
                  }} onTouchEnd={(e) => {
                    const start = touchStart.current; touchStart.current = null;
                    const touch = e.changedTouches[0];
                    if (!start || !touch || questionIndex < 0) return;
                    const dx = touch.clientX - start.x;
                    const dy = touch.clientY - start.y;
                    if (Math.abs(dx) < 80 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
                    const next = filteredQuestions[questionIndex + (dx < 0 ? 1 : -1)];
                    if (next) selectQuestion(next.id);
                  }}>
                    <div className={documentPaper}>{question ? (
                      <>
                        <div className="mx-auto max-w-4xl space-y-6">
                          <section className="space-y-3">
                            <div className="flex items-start gap-2"><button type="button" aria-label="返回阅读视图" title="返回阅读视图" className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => showDocument()}><ArrowLeft size={18} aria-hidden="true" /></button><div className="min-w-0 flex-1">{editingTitle ? <div className="space-y-2"><textarea aria-label="问题标题" className={input} rows={2} maxLength={5000} value={questionTitle} onChange={(e) => setQuestionTitle(e.target.value)} /><div className="flex gap-2"><button className={primary} disabled={busy || !questionTitle.trim()} onClick={() => void run(async () => { const updated = await apiClient.patch<Question>(`/interview/questions/${question.id}`, { content: questionTitle.trim() }); setQuestions((items) => items.map((item) => item.id === updated.id ? updated : item)); setEditingTitle(false); }, "问题已更新。")}>保存问题</button><button className={secondary} disabled={busy} onClick={() => setEditingTitle(false)}>取消</button></div></div> : <div className="flex items-start justify-between gap-3"><h2 className="whitespace-pre-wrap text-xl font-semibold leading-relaxed">{question.content}</h2><button type="button" aria-label="编辑问题" title="编辑问题" className="shrink-0 rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => { setQuestionTitle(question.content); setEditingTitle(true); }}><Pencil size={17} aria-hidden="true" /></button></div>}</div></div>
                            <div className="flex flex-wrap items-center gap-2" aria-label="问题标签">
                              {(question.tags || []).map((tag) => <span key={tag} className={questionTagStyle}><span className="break-all">#{tag}</span>{managingTags && <button type="button" className="ml-0.5 text-muted-foreground hover:text-foreground" aria-label={`移除标签 ${tag}`} disabled={busy} onClick={() => void updateQuestionTags(question, (question.tags || []).filter((value) => value !== tag))}>×</button>}</span>)}
                              {managingTags && <div className="relative flex items-center gap-1" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setTagSuggestionsOpen(false); }}>
                                <div className="flex items-center rounded-md border border-input bg-background"><input role="combobox" aria-label="添加标签" aria-expanded={tagSuggestionsOpen} aria-controls="question-tag-suggestions" aria-autocomplete="list" aria-activedescendant={tagSuggestionsOpen && tagSuggestionIndex >= 0 ? `question-tag-option-${tagSuggestionIndex}` : undefined} className="w-32 min-w-0 bg-transparent px-2 py-1 text-xs outline-none" placeholder="输入或选择标签" maxLength={50} value={tagInput} onFocus={() => setTagSuggestionsOpen(true)} onChange={(e) => { setTagInput(e.target.value); setTagSuggestionIndex(-1); setTagSuggestionsOpen(true); }} onKeyDown={(e) => { if (e.key === "ArrowDown" && tagSuggestions.length) { e.preventDefault(); setTagSuggestionsOpen(true); setTagSuggestionIndex((index) => Math.min(index + 1, tagSuggestions.length - 1)); } else if (e.key === "ArrowUp" && tagSuggestions.length) { e.preventDefault(); setTagSuggestionIndex((index) => Math.max(index - 1, 0)); } else if (e.key === "Escape") { setTagSuggestionsOpen(false); setTagSuggestionIndex(-1); } else if (e.key === "Enter") { e.preventDefault(); const tag = (tagSuggestionsOpen && tagSuggestionIndex >= 0 ? tagSuggestions[tagSuggestionIndex] : tagInput.trim().replace(/^#+/, "")) || ""; if (tag && !(question.tags || []).includes(tag)) void updateQuestionTags(question, [...(question.tags || []), tag]); } }} /><button type="button" aria-label="展开已有标签" className="px-2 text-xs text-muted-foreground" onMouseDown={(e) => e.preventDefault()} onClick={() => { setTagSuggestionsOpen((open) => !open); setTagSuggestionIndex(-1); }}>▾</button></div>
                                <button type="button" className="px-1 text-xs text-muted-foreground hover:text-foreground" disabled={busy || !tagInput.trim()} onClick={() => { const tag = tagInput.trim().replace(/^#+/, ""); if (tag && !(question.tags || []).includes(tag)) void updateQuestionTags(question, [...(question.tags || []), tag]); }}>添加</button>
                                {tagSuggestionsOpen && <div id="question-tag-suggestions" role="listbox" aria-label="已有标签" className="absolute left-0 top-full z-20 mt-1 max-h-48 w-60 overflow-y-auto rounded-md border border-border bg-popover p-1 text-xs shadow-lg">{tagSuggestions.length ? tagSuggestions.map((tag, index) => <button key={tag} id={`question-tag-option-${index}`} type="button" role="option" aria-selected={index === tagSuggestionIndex} disabled={busy} className={`block w-full rounded px-2 py-1.5 text-left break-all hover:bg-muted ${index === tagSuggestionIndex ? "bg-muted" : ""}`} onMouseDown={(e) => e.preventDefault()} onClick={() => void updateQuestionTags(question, [...(question.tags || []), tag])}>#{tag}</button>) : <p className="px-2 py-1.5 text-muted-foreground">没有匹配的已有标签，可输入新标签后添加。</p>}</div>}
                              </div>}
                              <button type="button" className="rounded-md px-1 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground" aria-expanded={managingTags} onClick={() => { setManagingTags((value) => !value); setTagInput(""); setTagSuggestionsOpen(false); setTagSuggestionIndex(-1); }}>{managingTags ? "完成" : "管理标签"}</button>
                            </div>
                            {questionSources.length > 0 && <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">查看问题来源</summary>{questionSources.map((source, i) => <p className="mt-2" key={i}>{source.url ? <a className="text-foreground underline" href={source.url} target="_blank" rel="noreferrer">{source.title || "查看来源"}</a> : <span>{source.title || "手动导入"}</span>}：{source.evidence}</p>)}</details>}
                          </section>
                          <div className="flex flex-wrap gap-2" aria-label="回答版本">{answers.map((a) => <button key={a.id} className={`${secondary} ${selectedAnswerId === a.id ? "border-foreground bg-muted font-semibold" : ""}`} aria-pressed={selectedAnswerId === a.id} onClick={() => { if (answerDirty && !window.confirm("当前回答有未保存的修改，确定切换版本吗？")) return; setAnswerDirty(false); setDraft(a.content); setVersionTitle(a.title); setSelectedAnswerId(a.id); selectProjectContext(a.project_id || ""); setVersionSettingsOpen(false); }}>{a.title}{a.project_id ? ` · ${projects.find((p) => p.id === a.project_id)?.company || "关联岗位"}` : a.title === "基础版" ? "" : " · 基础版"}</button>)}<button className={secondary} disabled={answersLoading || answersFailed} aria-pressed={!selectedAnswerId && versionTitle === "新版本"} onClick={() => { if (answerDirty && !window.confirm("当前回答有未保存的修改，确定新建版本吗？")) return; setSelectedAnswerId(""); setVersionTitle("新版本"); selectProjectContext(""); setVersionSettingsOpen(true); setAnswerDirty(true); }}>＋ 新建版本</button></div>
                          <section className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="text-muted-foreground">{versionTitle} · {projectId ? (projects.find((p) => p.id === projectId) ? `${projects.find((p) => p.id === projectId)?.company} · ${projects.find((p) => p.id === projectId)?.position}` : "关联岗位") : "不关联岗位"}</span><button type="button" className="rounded px-2 py-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-expanded={versionSettingsOpen} onClick={() => setVersionSettingsOpen((open) => !open)}>{versionSettingsOpen ? "收起" : "修改"}</button></div>
                            {versionSettingsOpen && <div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm">版本名称<input className={`${input} mt-1`} maxLength={255} value={versionTitle} onChange={(e) => { setVersionTitle(e.target.value); setAnswerDirty(true); }} /></label><label className="block text-sm">关联岗位<select className={`${input} mt-1`} value={projectId} onChange={(e) => { selectProjectContext(e.target.value); setAnswerDirty(true); }}><option value="">不关联岗位</option>{projects.map((p) => <option value={p.id} key={p.id}>{p.company} · {p.position}</option>)}</select></label></div>}
                            <div className="space-y-2">{!answersLoading && !answersFailed && <AnswerEditor key={`${question.id}:${selectedAnswerId || "new"}`} value={draft} onChange={(value) => { setDraft(value); setAnswerDirty(true); }} />}{draft.length > 20000 && <p role="alert" className="text-xs text-destructive">回答不能超过 20000 字，请缩短后保存。</p>}</div>
                            {answersLoading && <p role="status" className="text-xs text-muted-foreground">正在读取回答版本…</p>}
                            {answersFailed && <p role="alert" className="text-xs text-destructive">无法读取回答版本，请重新打开问题后重试。</p>}
                            <div className="flex items-center justify-between gap-3"><span className="text-xs text-muted-foreground">{answerDirty ? "有未保存的修改" : ""}</span><div className="flex flex-wrap gap-2"><TooltipProvider><Tooltip><TooltipTrigger asChild><span tabIndex={0} className="inline-flex"><button type="button" className={secondary} disabled={busy || answersLoading || answersFailed || editingTitle || !draft.trim()} onClick={() => openAnswerOptimization(question)}><Sparkles size={15} />AI 优化</button></span></TooltipTrigger><TooltipContent>AI 优化会开启新对话并调用模型，可能产生费用。</TooltipContent></Tooltip></TooltipProvider><button className={primary} disabled={busy || answersLoading || answersFailed || !draft.trim() || draft.length > 20000 || !versionTitle.trim() || !answerDirty} onClick={() => run(async () => { const payload = { title: versionTitle, content: draft, project_id: projectId || null }; const saved = selectedAnswerId ? await apiClient.patch<Answer>(`/interview/questions/${question.id}/answers/${selectedAnswerId}`, payload) : await apiClient.post<Answer>(`/interview/questions/${question.id}/answers`, payload); setAnswerDirty(false); try { const local = JSON.parse(sessionStorage.getItem(`${ANSWER_DRAFT_KEY}:${question.id}`) || "null") as AnswerOptimization | null; if (local?.questionId === question.id) sessionStorage.removeItem(`${ANSWER_DRAFT_KEY}:${question.id}`); } catch {} setSelectedAnswerId(saved.id); setVersionSettingsOpen(false); setAnswers(await all<Answer>(`/interview/questions/${question.id}/answers`)); await loadLibraryAnswers(); if (projectId) setProjectAnswers(await all<Answer>(`/interview/projects/${projectId}/answers`)); }, "回答已保存。")}>保存</button></div></div>
                          </section>
                        </div>
                      </>
                    ) : (
                      <div className="grid min-h-64 place-items-center text-sm text-muted-foreground">选择一道问题进行编辑。</div>
                    )}</div>
                  </div>}
                </section>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
