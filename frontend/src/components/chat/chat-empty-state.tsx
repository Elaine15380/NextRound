"use client";

import { ArrowUpRight, BookOpen, Code2, FileSearch, Sparkles } from "lucide-react";
import Link from "next/link";
import { useLocale } from "next-intl";

import { useAuth } from "@/hooks";
import { ROUTES } from "@/lib/constants";

const PROMPTS = [
  {
    icon: FileSearch,
    title: "Summarize my docs",
    prompt: "Summarize the key points from my latest indexed documents.",
  },
  {
    icon: BookOpen,
    title: "Explain a concept",
    prompt: "Explain how vector search and RAG work together — keep it under 200 words.",
  },
  {
    icon: Code2,
    title: "Write some code",
    prompt: "Write a Python function that hashes a password with bcrypt and verifies it.",
  },
  {
    icon: Sparkles,
    title: "Brainstorm",
    prompt: "Give me 5 ideas for an onboarding email sequence for a developer tool.",
  },
];
const PROMPTS_ZH = [
  { icon: FileSearch, title: "总结我的文档", prompt: "请总结我最近导入文档的重点。" },
  { icon: BookOpen, title: "解释一个概念", prompt: "请简要解释一个概念。" },
  { icon: Code2, title: "编写代码", prompt: "请帮我编写一段代码。" },
  { icon: Sparkles, title: "头脑风暴", prompt: "请帮我进行头脑风暴。" },
];

interface ChatEmptyStateProps {
  onPick: (prompt: string) => void;
  agentLabel?: string;
}

export function ChatEmptyState({ onPick, agentLabel = "pydantic_ai" }: ChatEmptyStateProps) {
  const { user } = useAuth();
  const zh = useLocale() === "zh";
  const firstName = user?.full_name?.split(" ")[0] || user?.email?.split("@")[0];

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-12 md:py-16">
      <div className="text-center">
        <div className="bg-muted text-foreground mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-2xl">
          <Sparkles className="h-5 w-5" />
        </div>
        <h2 className="text-foreground font-display text-2xl font-semibold tracking-tight md:text-3xl">
          {zh ? (firstName ? `${firstName}，今天需要什么帮助？` : "今天需要什么帮助？") : (firstName ? `How can I help, ${firstName}?` : "How can I help today?")}
        </h2>
        <p className="text-muted-foreground mx-auto mt-2 max-w-md text-sm leading-relaxed">
          {zh ? "提出问题，获取结合你的资料与工具的回答。" : "Ask anything — get streaming answers with tool calls and citations from your knowledge."}
        </p>
      </div>

      <div className="mt-8 grid gap-3 sm:grid-cols-2">
        {(zh ? PROMPTS_ZH : PROMPTS).map((p) => (
          <button
            key={p.title}
            type="button"
            onClick={() => onPick(p.prompt)}
            className="group border-border bg-card hover:border-foreground/30 hover:bg-accent flex items-start gap-3 rounded-xl border p-4 text-left transition-colors"
          >
            <span className="bg-muted text-muted-foreground group-hover:text-foreground flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors">
              <p.icon className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-foreground text-sm font-medium">{p.title}</p>
              <p className="text-muted-foreground mt-0.5 line-clamp-2 text-xs leading-relaxed">
                {p.prompt}
              </p>
            </div>
            <ArrowUpRight className="text-muted-foreground/50 group-hover:text-foreground mt-0.5 h-4 w-4 shrink-0 transition-colors" />
          </button>
        ))}
      </div>

      <Link href={ROUTES.INTERVIEW} className="border-border bg-card hover:border-foreground/30 hover:bg-accent mt-5 flex items-center gap-3 rounded-xl border p-4 transition-colors">
        <span className="bg-muted text-muted-foreground flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"><BookOpen className="h-4 w-4" /></span>
        <span className="min-w-0 flex-1"><span className="text-foreground block text-sm font-medium">{zh ? "面试准备与复盘" : "Interview preparation and review"}</span><span className="text-muted-foreground mt-0.5 block text-xs">{zh ? "按岗位整理问题、回答和面试记录。" : "Organize questions, answers and interview records by role."}</span></span>
        <ArrowUpRight className="text-muted-foreground/50 h-4 w-4 shrink-0" />
      </Link>

      <div className="text-muted-foreground mt-8 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs">
        <kbd className="border-border bg-card rounded px-1.5 py-0.5 font-mono text-[10px]">⌘K</kbd>
        <span>{zh ? "快捷命令" : "command palette"}</span>
        <span className="text-border">·</span>
        <kbd className="border-border bg-card rounded px-1.5 py-0.5 font-mono text-[10px]">/</kbd>
        <span>{zh ? "斜杠命令" : "slash commands"}</span>
        <span className="text-border">·</span>
        <span className="text-muted-foreground/70">Powered by {agentLabel}</span>
      </div>
    </div>
  );
}

