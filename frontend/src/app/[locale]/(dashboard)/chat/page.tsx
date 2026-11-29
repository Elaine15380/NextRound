"use client";

import { useEffect, useState } from "react";
import { ChatContainer, ConversationSidebar } from "@/components/chat";
import { useChatStore, useConversationStore } from "@/stores";
import { ANSWER_OPTIMIZATION_KEY, buildAnswerOptimizationPrompt, type AnswerOptimization } from "@/lib/answer-optimization-chat";
import { apiClient } from "@/lib/api-client";
import { useLanguage } from "@/lib/ui-language";

export default function ChatPage() {
  const tr = useLanguage();
  const [reviewSession, setReviewSession] = useState<string | null | undefined>(undefined);
  const [optimizationPrompt, setOptimizationPrompt] = useState<string | null>(null);
  const [optimizationError, setOptimizationError] = useState("");
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const id = params.get("review_session");
    const optimizing = params.get("optimize_answer") === "1";
    if (id || optimizing) {
      useConversationStore.getState().reset();
      useChatStore.getState().clearMessages();
    }
    void (async () => {
      if (optimizing) {
        try {
          const data = JSON.parse(sessionStorage.getItem(ANSWER_OPTIMIZATION_KEY) || "null") as AnswerOptimization | null;
          if (!data || typeof data.question !== "string" || typeof data.answer !== "string" || !data.answer.trim()) throw new Error("无法读取待优化的回答，请返回问题库重试。");
          if (data.projectId) {
            const context = await apiClient.get<{ job_description: string }>(`/interview/projects/${data.projectId}/jd-context`);
            data.jobDescription = context.job_description;
          }
          if (active) setOptimizationPrompt(buildAnswerOptimizationPrompt(data));
        } catch (error) { if (active) setOptimizationError(error instanceof Error ? error.message : "无法读取复盘上下文，请返回问题库重试。"); }
      }
      if (active) setReviewSession(id);
    })();
    return () => { active = false; };
  }, []);
  if (reviewSession === undefined) return <p role="status" className="p-6 text-sm text-muted-foreground">{tr("正在打开聊天…", "Opening chat…")}</p>;
  return (
    <div className="-mx-3 -mt-4 flex min-h-0 flex-1 sm:-mx-6 sm:-mt-8 lg:-mb-8">
      <ConversationSidebar />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {optimizationError && <p role="alert" className="p-4 text-sm text-destructive">{optimizationError}</p>}
        <ChatContainer reviewSessionId={reviewSession} optimizationPrompt={optimizationPrompt} />
      </div>
    </div>
  );
}
