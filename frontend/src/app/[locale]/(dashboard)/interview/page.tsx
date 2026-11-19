"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  BriefcaseBusiness,
  ClipboardList,
  LayoutDashboard,
  Plus,
  Sparkles,
  UserRound,
} from "lucide-react";
import { QuestionLibraryTools } from "@/components/dashboard/question-library-tools";
import { ResumeLibrary } from "@/components/dashboard/resume-library";
import { buttonVariants } from "@/components/ui/button";
import { apiClient } from "@/lib/api-client";

type Project = { id: string; company: string; position: string; job_description: string };
type Resume = { id: string; title: string; project_id: string | null };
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
  confirmed_pairs: Pair[] | null;
  review_result: Review | null;
};
type SessionHistory = {
  id: string;
  revision: number;
  created_at: string;
  confirmed_pairs: Pair[] | null;
  review_result: Review | null;
};
type Source = { url: string; title: string; snippet: string };
type Candidate = {
  question: string;
  matching_source_count: number;
  evidence: { source_index: number; quote: string }[];
};
type SearchRun = {
  id: string;
  sources: Source[];
  questions: { questions: Candidate[] };
  message: string;
};
type Revision = { revised_answer: string; revision_notes: string[]; facts_to_confirm: string[] };
type QuestionSource = { url: string; title: string; evidence: string };
type View = "home" | "projects" | "questions" | "facts";
const input =
  "border-input placeholder:text-muted-foreground focus-visible:ring-ring w-full rounded-md border bg-transparent px-3 py-2 text-sm shadow-sm transition-colors focus-visible:ring-1 focus-visible:outline-none";
const primary = buttonVariants();
const secondary = buttonVariants({ variant: "outline" });
const card = "border-border bg-card rounded-xl border p-4 sm:p-5";

async function all<T>(path: string): Promise<T[]> {
  const result: T[] = [];
  for (let skip = 0; ; skip += 100) {
    const page = await apiClient.get<T[]>(
      `${path}${path.includes("?") ? "&" : "?"}skip=${skip}&limit=100`,
    );
    result.push(...page);
    if (page.length < 100) return result;
  }
}

export default function InterviewPage() {
  const [view, setView] = useState<View>("home");
  const [projects, setProjects] = useState<Project[]>([]);
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [selectedResume, setSelectedResume] = useState("");
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [projectAnswers, setProjectAnswers] = useState<Answer[]>([]);
  const [projectAnswersLoading, setProjectAnswersLoading] = useState(false);
  const [projectAnswersError, setProjectAnswersError] = useState(false);
  const [questionSources, setQuestionSources] = useState<QuestionSource[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [projectId, setProjectId] = useState("");
  const [creatingProject, setCreatingProject] = useState(false);
  const [questionId, setQuestionId] = useState("");
  const [attachQuestionId, setAttachQuestionId] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [history, setHistory] = useState<SessionHistory[]>([]);
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [projectTab, setProjectTab] = useState<"job" | "prepare" | "review">("job");
  const [company, setCompany] = useState("");
  const [position, setPosition] = useState("");
  const [jd, setJd] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [searchRun, setSearchRun] = useState<SearchRun | null>(null);
  const [newQuestion, setNewQuestion] = useState("");
  const [category, setCategory] = useState("通用");
  const [filter, setFilter] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [tagInput, setTagInput] = useState("");
  const [draft, setDraft] = useState("");
  const [answerDirty, setAnswerDirty] = useState(false);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const [notes, setNotes] = useState("");
  const [versionTitle, setVersionTitle] = useState("基础版");
  const [revision, setRevision] = useState<Revision | null>(null);
  const [transcript, setTranscript] = useState("");
  const [sessionTitle, setSessionTitle] = useState("面试复盘");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const project = projects.find((p) => p.id === projectId);
  const question = questions.find((q) => q.id === questionId);
  const allTags = [...new Set(questions.flatMap((q) => q.tags || []))].sort((a, b) => a.localeCompare(b));
  const filteredQuestions = questions.filter((q) => `${q.content} ${q.category} ${(q.tags || []).join(" ")}`.toLowerCase().includes(filter.toLowerCase()) && (!tagFilter || (q.tags || []).includes(tagFilter)));
  const questionIndex = filteredQuestions.findIndex((q) => q.id === questionId);
  const pairsDirty = JSON.stringify(pairs) !== JSON.stringify(session?.confirmed_pairs || []);

  const refresh = useCallback(async () => {
    const [p, q] = await Promise.all([
      all<Project>("/interview/projects"),
      all<Question>("/interview/questions"),
    ]);
    setProjects(p);
    setQuestions(q);
  }, []);
  useEffect(() => {
    refresh()
      .catch(() => setError("加载失败，请检查登录状态并重试。"))
      .finally(() => setLoading(false));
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
    }
    restoreLocation();
    window.addEventListener("popstate", restoreLocation);
    return () => window.removeEventListener("popstate", restoreLocation);
  }, []);
  useEffect(() => {
    let active = true;
    setAnswers([]);
    setQuestionSources([]);
    setDraft("");
    setRevision(null);
    if (questionId) {
      all<Answer>(`/interview/questions/${questionId}/answers`)
        .then((items) => {
          if (active) setAnswers(items);
        })
        .catch(() => {
          if (active) setError("无法读取回答版本。");
        });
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
    setSelectedResume("");
    setResumes([]);
    setProjectAnswersError(false);
    setProjectAnswersLoading(Boolean(projectId));
    setSession(null);
    setPairs([]);
    setSuggestions([]);
    setSearchRun(null);
    setRevision(null);
    if (projectId) {
      all<Resume>("/interview/resumes").then((items) => { if (active) setResumes(items); }).catch(() => { if (active) setError("无法读取简历版本。"); });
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
  }, [projectId]);

  async function run(fn: () => Promise<void>, success?: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await fn();
      if (success) setMessage(success);
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败，请重试。");
    } finally {
      setBusy(false);
    }
  }
  function navigate(next: View, selectedProject = projectId) {
    const params = new URLSearchParams(window.location.search);
    if (next === "home") params.delete("view");
    else params.set("view", next);
    if (selectedProject) params.set("project", selectedProject);
    else params.delete("project");
    const query = params.toString();
    window.history.pushState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    setView(next);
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
  function selectQuestion(id: string) {
    if (id === questionId) return;
    if (answerDirty && !window.confirm("当前回答有未保存的修改，确定切换问题吗？")) return;
    setAnswerDirty(false);
    setNotes("");
    setVersionTitle("基础版");
    setQuestionId(id);
    setTagInput("");
  }
  async function updateQuestionTags(item: Question, tags: string[]) {
    await run(async () => {
      const updated = await apiClient.patch<Question>(`/interview/questions/${item.id}`, { tags });
      setQuestions((items) => items.map((q) => q.id === item.id ? updated : q));
      setTagInput("");
    }, "标签已保存。");
  }
  function selectSession(item: Session) {
    setSession(item);
    setPairs(item.confirmed_pairs || item.draft_pairs || []);
    setHistory([]);
    setAttachQuestionId("");
  }
  async function reloadSessions() {
    if (projectId) setSessions(await all<Session>(`/interview/sessions?project_id=${projectId}`));
  }
  async function addQuestion(content: string, source = "用户添加") {
    const saved = await apiClient.post<Question>("/interview/questions", {
      content,
      category,
      source,
    });
    await refresh();
    setQuestionId(saved.id);
    setNewQuestion("");
    navigate("questions");
  }
  async function upload(file: File) {
    if (file.size > 10 * 1024 * 1024) throw new Error("文件不能超过 10 MB。");
    const form = new FormData();
    form.set("file", file);
    const response = await fetch("/api/interview/sessions/parse-document", {
      method: "POST",
      body: form,
    });
    const data = await response.json();
    if (!response.ok)
      throw new Error(typeof data.detail === "string" ? data.detail : "文件解析失败。");
    setTranscript(data.text);
    setMessage(data.message);
  }

  const nav = [
    { id: "home" as View, label: "工作台", icon: LayoutDashboard },
    { id: "projects" as View, label: "面试项目", icon: BriefcaseBusiness },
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
            {error}
          </div>
        )}
        {message && (
          <div
            role="status"
            className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm"
          >
            {message}
          </div>
        )}
        {loading && (
          <p role="status" className="text-muted-foreground text-sm">
            正在加载工作空间…
          </p>
        )}
        {!loading && (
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
                {projectId && (
                  <div className="flex justify-end">
                    <button
                      className={secondary}
                      onClick={() => {
                        setProjectId("");
                        navigate("projects", "");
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
                      <label className="mt-3 block text-sm">
                        岗位描述
                        <textarea
                          className={`${input} mt-1`}
                          rows={5}
                          maxLength={20000}
                          value={jd}
                          onChange={(e) => setJd(e.target.value)}
                        />
                      </label>
                      <button
                        className={`${primary} mt-3`}
                        disabled={busy || !company.trim() || !position.trim() || !jd.trim()}
                        onClick={() =>
                          run(async () => {
                            const item = await apiClient.post<Project>("/interview/projects", {
                              company,
                              position,
                              job_description: jd,
                            });
                            await refresh();
                            setCompany("");
                            setPosition("");
                            setJd("");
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
                      <div className="flex items-center gap-3">
                        <span className="grid h-11 w-11 place-items-center rounded-xl bg-foreground/5 text-lg font-bold text-foreground">
                          {project.company.slice(0, 1)}
                        </span>
                        <div>
                          <h2 className="text-lg font-semibold">{project.position}</h2>
                          <p className="text-sm text-muted-foreground">{project.company}</p>
                        </div>
                      </div>
                      <nav className="mt-5 flex gap-5 border-b border-border">
                        {(
                          [
                            { id: "job", name: "岗位信息" },
                            { id: "prepare", name: "准备问题" },
                            { id: "review", name: "面试复盘" },
                          ] as const
                        ).map((tab) => (
                          <button
                            key={tab.id}
                            className={`border-b-2 pb-3 text-sm ${projectTab === tab.id ? "border-brand font-semibold text-foreground" : "border-transparent text-muted-foreground"}`}
                            onClick={() => setProjectTab(tab.id)}
                          >
                            {tab.name}
                          </button>
                        ))}
                      </nav>
                      {projectTab === "job" && (
                        <div className="pt-5">
                          <h3 className="font-semibold">岗位描述</h3>
                          <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-muted-foreground">
                            {project.job_description}
                          </p>
                        </div>
                      )}
                      {projectTab === "prepare" && (
                        <div className="space-y-4 pt-5">
                          <div className="border-border rounded-lg border p-4">
                            <h3 className="font-semibold">这个岗位的已保存回答</h3>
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
                          </div>
                          <label className="block text-sm">选择本次使用的简历（可选）
                            <select className={`${input} mt-1`} value={selectedResume} onChange={(e) => setSelectedResume(e.target.value)}>
                              <option value="">不使用简历</option>
                              {resumes.filter((r) => !r.project_id || r.project_id === projectId).map((r) => <option value={r.id} key={r.id}>{r.title}{r.project_id ? " · 当前岗位" : " · 未关联岗位"}</option>)}
                            </select>
                            <span className="mt-1 block text-xs text-muted-foreground">生成问题时会将所选简历的识别文字发送给模型，可能存在识别误差。</span>
                          </label>
                          <p className="text-xs text-muted-foreground">
                            生成问题或整理面经将调用模型，可能产生费用。网上检索会向搜索引擎发送公司与岗位名称。
                          </p>
                          <div className="flex flex-wrap gap-2">
                            <button
                              className={primary}
                              disabled={busy}
                              onClick={() =>
                                run(async () => {
                                  const result = await apiClient.post<{ questions: string[] }>(
                                    `/interview/projects/${project.id}/suggest-questions`,
                                    { fact_ids: [], resume_id: selectedResume || null },
                                  );
                                  setSuggestions(result.questions);
                                })
                              }
                            >
                              <Sparkles size={15} />
                              根据岗位生成问题
                            </button>
                            <button
                              className={secondary}
                              disabled={busy}
                              onClick={() =>
                                run(async () =>
                                  setSearchRun(
                                    await apiClient.post<SearchRun>(
                                      `/interview/projects/${project.id}/search-questions`,
                                    ),
                                  ),
                                )
                              }
                            >
                              检索网上面经
                            </button>
                          </div>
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
                                  setCategory("岗位准备");
                                }}
                              >
                                选用
                              </button>
                            </div>
                          ))}
                          {searchRun && (
                            <div className="space-y-3 rounded-lg bg-muted/50 p-4">
                              <p className="text-xs text-muted-foreground">{searchRun.message}</p>
                              {searchRun.questions.questions.map((c, i) => (
                                <div key={i} className="border-t border-border pt-3 text-sm">
                                  <p className="font-medium">{c.question}</p>
                                  <p className="mt-1 text-xs text-muted-foreground">
                                    {c.matching_source_count} 条可核对摘要引用，不代表实际面试频率。
                                  </p>
                                  {c.evidence.map((e) => {
                                    const source = searchRun.sources[e.source_index];
                                    return (
                                      source && (
                                        <p key={e.source_index} className="mt-1 text-xs">
                                          <a
                                            className="text-foreground underline"
                                            href={source.url}
                                            target="_blank"
                                            rel="noreferrer"
                                          >
                                            {source.title || "查看来源"}
                                          </a>
                                          ：{e.quote}
                                        </p>
                                      )
                                    );
                                  })}
                                  <button
                                    className={`${secondary} mt-2`}
                                    disabled={busy}
                                    onClick={() =>
                                      run(async () => {
                                        const q = await apiClient.post<Question>(
                                          `/interview/search-runs/${searchRun.id}/confirm`,
                                          {
                                            candidate_index: i,
                                            content: c.question,
                                            category: "面经",
                                          },
                                        );
                                        await refresh();
                                        setQuestionId(q.id);
                                        navigate("questions");
                                      }, "问题及可核对来源已保存。")
                                    }
                                  >
                                    确认加入问题库
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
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
                          <label className="block text-sm">
                            分类
                            <input
                              className={`${input} mt-1`}
                              value={category}
                              onChange={(e) => setCategory(e.target.value)}
                              maxLength={100}
                            />
                          </label>
                          <button
                            className={secondary}
                            disabled={busy || !newQuestion.trim() || !category.trim()}
                            onClick={() => run(() => addQuestion(newQuestion), "问题已保存。")}
                          >
                            确认并加入问题库
                          </button>
                        </div>
                      )}
                      {projectTab === "review" && (
                        <div className="space-y-4 pt-5">
                          <div>
                            <h3 className="font-semibold">面试复盘</h3>
                            <p className="mt-1 text-xs text-muted-foreground">
                              上传或粘贴已转写的文字，检查后创建记录。整理和复盘会调用模型，可能产生费用。
                            </p>
                          </div>
                          <label className="block text-sm">
                            导入文件（TXT、DOCX、PDF、图片；最多 10 MB）
                            <input
                              type="file"
                              className="mt-2 block w-full text-sm"
                              accept=".txt,.docx,.pdf,.png,.jpg,.jpeg,.webp,.gif"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) run(() => upload(file));
                                e.target.value = "";
                              }}
                            />
                          </label>
                          <label className="block text-sm">
                            识别或粘贴的原文
                            <textarea
                              className={`${input} mt-1`}
                              rows={6}
                              maxLength={20000}
                              value={transcript}
                              onChange={(e) => setTranscript(e.target.value)}
                            />
                          </label>
                          <label className="block text-sm">
                            记录名称
                            <input
                              className={`${input} mt-1`}
                              maxLength={255}
                              value={sessionTitle}
                              onChange={(e) => setSessionTitle(e.target.value)}
                            />
                          </label>
                          <button
                            className={primary}
                            disabled={busy || !transcript.trim() || !sessionTitle.trim()}
                            onClick={() =>
                              run(async () => {
                                const item = await apiClient.post<Session>("/interview/sessions", {
                                  project_id: project.id,
                                  title: sessionTitle,
                                  raw_transcript: transcript,
                                });
                                selectSession(item);
                                setTranscript("");
                                await reloadSessions();
                              }, "面试记录已保存。")
                            }
                          >
                            保存面试记录
                          </button>
                          {sessions.length > 0 && (
                            <label className="block text-sm">
                              历史面试记录
                              <select
                                className={`${input} mt-1`}
                                value={session?.id || ""}
                                onChange={(e) => {
                                  const item = sessions.find((s) => s.id === e.target.value);
                                  if (item) selectSession(item);
                                  else {
                                    setSession(null);
                                    setPairs([]);
                                  }
                                }}
                              >
                                <option value="">选择记录</option>
                                {sessions.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.title}
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}
                          {session && (
                            <div className="space-y-3 rounded-lg border border-border p-4">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <h4 className="font-semibold">{session.title}</h4>
                                <button
                                  className={secondary}
                                  disabled={busy}
                                  onClick={() =>
                                    run(async () => {
                                      const item = await apiClient.post<Session>(
                                        `/interview/sessions/${session.id}/extract`,
                                      );
                                      setSession(item);
                                      setPairs(item.draft_pairs || []);
                                      await reloadSessions();
                                    })
                                  }
                                >
                                  整理问答
                                </button>
                              </div>
                              <details>
                                <summary className="cursor-pointer text-sm text-foreground">
                                  查看原始转写
                                </summary>
                                <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
                                  {session.raw_transcript}
                                </p>
                              </details>
                              <p className="text-xs text-muted-foreground">
                                检查说话人和内容，可修改、增加或移除问答；确认后才能复盘。
                              </p>
                              {pairs.map((pair, i) => (
                                <div key={i} className="space-y-2 rounded-lg bg-muted/50 p-3">
                                  <div className="flex justify-between">
                                    <strong className="text-sm">问答 {i + 1}</strong>
                                    <button
                                      className="text-xs text-destructive"
                                      onClick={() => setPairs(pairs.filter((_, n) => n !== i))}
                                    >
                                      移除
                                    </button>
                                  </div>
                                  {(
                                    [
                                      ["question", "面试问题"],
                                      ["answer", "你的回答"],
                                      ["source_excerpt", "原文依据"],
                                      ["uncertainty", "待确认内容"],
                                    ] as const
                                  ).map(([key, label]) => (
                                    <label key={key} className="block text-xs">
                                      {label}
                                      <textarea
                                        className={`${input} mt-1`}
                                        rows={key === "answer" ? 3 : 2}
                                        value={pair[key]}
                                        onChange={(e) =>
                                          setPairs(
                                            pairs.map((p, n) =>
                                              n === i ? { ...p, [key]: e.target.value } : p,
                                            ),
                                          )
                                        }
                                      />
                                    </label>
                                  ))}
                                </div>
                              ))}
                              <div className="flex flex-wrap gap-2">
                                <button
                                  className={secondary}
                                  onClick={() =>
                                    setPairs([
                                      ...pairs,
                                      {
                                        question: "",
                                        answer: "",
                                        source_excerpt: "",
                                        uncertainty: "",
                                      },
                                    ])
                                  }
                                >
                                  ＋ 添加问答
                                </button>
                                <button
                                  className={primary}
                                  disabled={busy || !pairs.length}
                                  onClick={() =>
                                    run(async () => {
                                      const item = await apiClient.put<Session>(
                                        `/interview/sessions/${session.id}/confirmed-pairs`,
                                        { pairs, expected_revision: session.revision },
                                      );
                                      selectSession(item);
                                      await reloadSessions();
                                    }, "问答已确认。")
                                  }
                                >
                                  确认问答
                                </button>
                                <button
                                  className={secondary}
                                  disabled={busy || !session.confirmed_pairs?.length || pairsDirty}
                                  onClick={() =>
                                    run(async () => {
                                      const item = await apiClient.post<Session>(
                                        `/interview/sessions/${session.id}/review`,
                                      );
                                      setSession(item);
                                      await reloadSessions();
                                    })
                                  }
                                >
                                  生成整场复盘
                                </button>
                              </div>
                              <button
                                className={secondary}
                                disabled={busy}
                                onClick={() =>
                                  run(async () =>
                                    setHistory(
                                      await all<SessionHistory>(
                                        `/interview/sessions/${session.id}/history`,
                                      ),
                                    ),
                                  )
                                }
                              >
                                查看历史记录
                              </button>
                              {history.map((h) => (
                                <details
                                  key={h.id}
                                  className="rounded-lg border border-border p-3 text-sm"
                                >
                                  <summary className="cursor-pointer">
                                    历史版本 {h.revision} ·{" "}
                                    {new Date(h.created_at).toLocaleString()}
                                  </summary>
                                  {h.confirmed_pairs?.map((p, i) => (
                                    <p className="mt-2 whitespace-pre-wrap" key={i}>
                                      问题：{p.question}
                                      <br />
                                      回答：{p.answer}
                                    </p>
                                  ))}
                                  {h.review_result && (
                                    <p className="mt-2 whitespace-pre-wrap">
                                      复盘：{h.review_result.summary}
                                    </p>
                                  )}
                                </details>
                              ))}
                              {session.review_result && (
                                <div className="space-y-2 rounded-lg bg-muted/50 p-4 text-sm">
                                  <h4 className="font-semibold">整场复盘</h4>
                                  <p className="whitespace-pre-wrap">
                                    {session.review_result.summary}
                                  </p>
                                  {session.review_result.strengths.map((item, i) => (
                                    <p key={i}>值得保留：{item}</p>
                                  ))}
                                  {session.review_result.improvements.map((item, i) => (
                                    <p key={i}>
                                      问答 {item.pair_index + 1}：{item.observation}；建议：
                                      {item.suggestion}
                                    </p>
                                  ))}
                                  {session.review_result.missing_information.map((item, i) => (
                                    <p key={i}>待补充：{item}</p>
                                  ))}
                                </div>
                              )}
                              {session.confirmed_pairs?.length ? (
                                <label className="block text-sm">
                                  保存问答到
                                  <select
                                    className={`${input} mt-1`}
                                    value={attachQuestionId}
                                    onChange={(e) => setAttachQuestionId(e.target.value)}
                                  >
                                    <option value="">新建问题</option>
                                    {questions.map((q) => (
                                      <option key={q.id} value={q.id}>
                                        {q.content}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              ) : null}
                              {session.confirmed_pairs?.map((pair, i) => (
                                <div key={i} className="flex items-center gap-2 text-sm">
                                  <span className="flex-1 truncate">
                                    {pair.question || `问答 ${i + 1}`}
                                  </span>
                                  <button
                                    className={secondary}
                                    disabled={busy || pairsDirty || !pair.question || !pair.answer}
                                    onClick={() =>
                                      run(async () => {
                                        await apiClient.post(
                                          `/interview/sessions/${session.id}/save-pair`,
                                          {
                                            pair_index: i,
                                            expected_revision: session.revision,
                                            category: "面试复盘",
                                            title: session.title,
                                            question_id: attachQuestionId || null,
                                          },
                                        );
                                        const item = await apiClient.get<Session>(
                                          `/interview/sessions/${session.id}`,
                                        );
                                        setSession(item);
                                        await refresh();
                                        setProjectAnswers(
                                          await all<Answer>(
                                            `/interview/projects/${project.id}/answers`,
                                          ),
                                        );
                                        await reloadSessions();
                                      }, "问答已加入问题库。")
                                    }
                                  >
                                    保存到问题库
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
            {view === "questions" && (
              <>
                <QuestionLibraryTools onChanged={refresh} />
                <section className="grid overflow-hidden rounded-xl border border-border bg-card md:grid-cols-[280px_1fr]">
                  <div className="border-b border-border p-4 md:border-b-0 md:border-r">
                    <h2 className="font-semibold">全部问题</h2>
                    <input
                      className={`${input} my-3`}
                      placeholder="搜索问题或标签"
                      aria-label="搜索问题"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    />
                    {allTags.length > 0 && <div className="mb-3 flex flex-wrap gap-1.5" aria-label="标签筛选">
                      <button className={`rounded-full px-2 py-1 text-xs ${!tagFilter ? "bg-foreground text-background" : "bg-muted"}`} onClick={() => setTagFilter("")}>全部</button>
                      {allTags.map((tag) => <button key={tag} className={`rounded-full px-2 py-1 text-xs ${tagFilter === tag ? "bg-foreground text-background" : "bg-muted"}`} onClick={() => setTagFilter(tagFilter === tag ? "" : tag)}>#{tag}</button>)}
                    </div>}
                    {filteredQuestions.map((q) => (
                        <button
                          key={q.id}
                          onClick={() => selectQuestion(q.id)}
                          className={`block w-full rounded-lg p-3 text-left text-sm ${questionId === q.id ? "bg-foreground/5 text-foreground" : "hover:bg-accent"}`}
                        >
                          <span className="block font-medium">{q.content}</span>
                          <span className="text-xs text-muted-foreground">
                            {(q.tags || []).length ? (q.tags || []).map((tag) => `#${tag}`).join(" ") : q.category} · {q.source}
                          </span>
                        </button>
                      ))}
                    {!questions.length && (
                      <p className="py-3 text-sm text-muted-foreground">
                        还没有问题，可以新建或导入。
                      </p>
                    )}
                  </div>
                  <div className="min-w-0 p-5" onTouchStart={(e) => {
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
                    {question ? (
                      <>
                        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
                          <span className="text-xs text-muted-foreground">{questionIndex >= 0 ? `第 ${questionIndex + 1} / ${filteredQuestions.length} 题` : "当前问题不在筛选结果中"} · 可左右滑动切换</span>
                          <div className="flex gap-2"><button className={secondary} disabled={questionIndex <= 0} onClick={() => { const next = filteredQuestions[questionIndex - 1]; if (next) selectQuestion(next.id); }}>上一题</button><button className={secondary} disabled={questionIndex < 0 || questionIndex >= filteredQuestions.length - 1} onClick={() => { const next = filteredQuestions[questionIndex + 1]; if (next) selectQuestion(next.id); }}>下一题</button></div>
                        </div>
                        <h2 className="mt-3 text-lg font-semibold">{question.content}</h2>
                        <div className="mt-3 flex flex-wrap items-center gap-2" aria-label="问题标签">
                          {(question.tags || []).map((tag) => <span key={tag} className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-1 text-xs">#{tag}<button aria-label={`移除标签 ${tag}`} disabled={busy} onClick={() => void updateQuestionTags(question, (question.tags || []).filter((value) => value !== tag))}>×</button></span>)}
                          <input className="border-input w-32 rounded-md border bg-transparent px-2 py-1 text-xs" aria-label="添加标签" placeholder="输入标签" maxLength={50} value={tagInput} onChange={(e) => setTagInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const tag = tagInput.trim().replace(/^#+/, ""); if (tag && !(question.tags || []).includes(tag)) void updateQuestionTags(question, [...(question.tags || []), tag]); } }} />
                          <button className="text-xs text-muted-foreground underline" disabled={busy || !tagInput.trim()} onClick={() => { const tag = tagInput.trim().replace(/^#+/, ""); if (tag && !(question.tags || []).includes(tag)) void updateQuestionTags(question, [...(question.tags || []), tag]); }}>添加标签</button>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          选择岗位后可针对该 JD 生成修改稿。
                        </p>
                        {questionSources.length > 0 && (
                          <details className="mt-3 text-xs">
                            <summary className="cursor-pointer text-foreground">
                              查看问题来源
                            </summary>
                            {questionSources.map((source, i) => (
                              <p className="mt-2" key={i}>
                                <a
                                  className="text-foreground underline"
                                  href={source.url}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  {source.title || "查看来源"}
                                </a>
                                ：{source.evidence}
                              </p>
                            ))}
                          </details>
                        )}
                        <label className="mt-4 block text-sm">
                          关联岗位
                          <select
                            className={`${input} mt-1`}
                            value={projectId}
                            onChange={(e) => selectProjectContext(e.target.value)}
                          >
                            <option value="">基础版，不关联岗位</option>
                            {projects.map((p) => (
                              <option value={p.id} key={p.id}>
                                {p.company} · {p.position}
                              </option>
                            ))}
                          </select>
                        </label>
                        <div className="mt-4 flex flex-wrap gap-2">
                          {answers.map((a) => (
                            <button
                              key={a.id}
                              className={secondary}
                              onClick={() => {
                                if (answerDirty && !window.confirm("当前回答有未保存的修改，确定切换版本吗？")) return;
                                setAnswerDirty(false);
                                setNotes("");
                                setDraft(a.content);
                                setVersionTitle(a.title);
                                selectProjectContext(a.project_id || "");
                                setRevision(null);
                              }}
                            >
                              {a.title}
                              {a.project_id
                                ? ` · ${projects.find((p) => p.id === a.project_id)?.company || "关联岗位"}`
                                : " · 基础版"}
                            </button>
                          ))}
                        </div>
                        <label className="mt-4 block text-sm">
                          回答逐字稿
                          <textarea
                            className={`${input} mt-1`}
                            rows={7}
                            maxLength={20000}
                            value={draft}
                            onChange={(e) => {
                              setDraft(e.target.value);
                              setAnswerDirty(true);
                              setRevision(null);
                            }}
                          />
                        </label>
                        <label className="mt-3 block text-sm">
                          真实补充或修改想法
                          <textarea
                            className={`${input} mt-1`}
                            rows={3}
                            maxLength={20000}
                            value={notes}
                            onChange={(e) => {
                              setNotes(e.target.value);
                              setAnswerDirty(true);
                              setRevision(null);
                            }}
                          />
                        </label>
                        <p className="mt-2 text-xs text-muted-foreground">
                          改写会调用模型，可能产生费用；结果需要你检查确认。
                        </p>
                        <button
                          className={`${secondary} mt-3`}
                          disabled={busy || !project || !draft.trim()}
                          onClick={() =>
                            run(async () => {
                              const userNotes = notes.trim() ? `用户补充：\n${notes.trim()}` : "请优化表达。";
                              if (userNotes.length > 20000)
                                throw new Error("经历和补充内容过长，请减少后重试。");
                              setRevision(
                                await apiClient.post<Revision>("/interview/revise", {
                                  job_description: project!.job_description,
                                  interview_question: question.content,
                                  original_answer: draft,
                                  review_feedback: "请清晰表达，不添加未确认的事实。",
                                  user_notes: userNotes,
                                }),
                              );
                            })
                          }
                        >
                          <Sparkles size={15} />
                          生成回答修改稿
                        </button>
                        {revision && (
                          <div className="mt-3 space-y-2 rounded-lg bg-muted/50 p-4 text-sm">
                            <p className="whitespace-pre-wrap">{revision.revised_answer}</p>
                            <p>修改说明：{revision.revision_notes.join("；") || "无"}</p>
                            <p>待确认：{revision.facts_to_confirm.join("；") || "无"}</p>
                            <button
                              className="text-foreground underline"
                              onClick={() => {
                                setDraft(revision.revised_answer);
                                setAnswerDirty(true);
                                setRevision(null);
                              }}
                            >
                              采用并继续编辑
                            </button>
                          </div>
                        )}
                        <label className="mt-4 block text-sm">
                          版本名称
                          <input
                            className={`${input} mt-1`}
                            maxLength={255}
                            value={versionTitle}
                            onChange={(e) => { setVersionTitle(e.target.value); setAnswerDirty(true); }}
                          />
                        </label>
                        <button
                          className={`${primary} mt-3`}
                          disabled={busy || !draft.trim() || !versionTitle.trim()}
                          onClick={() =>
                            run(async () => {
                              await apiClient.post(`/interview/questions/${question.id}/answers`, {
                                title: versionTitle,
                                content: draft,
                                project_id: projectId || null,
                              });
                              setAnswerDirty(false);
                              setAnswers(
                                await all<Answer>(`/interview/questions/${question.id}/answers`),
                              );
                              if (projectId)
                                setProjectAnswers(
                                  await all<Answer>(`/interview/projects/${projectId}/answers`),
                                );
                            }, "新版本已保存，旧版本仍然保留。")
                          }
                        >
                          保存新版本
                        </button>
                      </>
                    ) : (
                      <div className="grid min-h-64 place-items-center text-center text-sm text-muted-foreground">
                        <div>
                          <ClipboardList className="mx-auto mb-3 text-foreground/50" size={32} />
                          从左侧选择一道问题，开始准备回答。
                        </div>
                      </div>
                    )}
                  </div>
                </section>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
