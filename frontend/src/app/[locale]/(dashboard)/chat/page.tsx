"use client";

import { useEffect, useState } from "react";
import { ChatContainer, ConversationSidebar } from "@/components/chat";
import { useChatStore, useConversationStore } from "@/stores";
import { ANSWER_OPTIMIZATION_KEY, buildAnswerOptimizationPrompt, type AnswerOptimization } from "@/lib/answer-optimization-chat";
import { useLanguage } from "@/lib/ui-language";

export default function ChatPage() {
  const tr = useLanguage();
  const [reviewSession, setReviewSession] = useState<string | null | undefined>(undefined);
  const [optimization, setOptimization] = useState<AnswerOptimization | null>(null);
  const [optimizationError, setOptimizationError] = useState("");
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get("review_session");
    const optimizing = params.get("optimize_answer") === "1";
    if (id || optimizing) {
      useConversationStore.getState().reset();
      useChatStore.getState().clearMessages();
    }
    if (optimizing) {
      try {
        const data = JSON.parse(sessionStorage.getItem(ANSWER_OPTIMIZATION_KEY) || "null") as AnswerOptimization | null;
        if (!data || typeof data.question !== "string" || typeof data.answer !== "string" || !data.answer.trim()) {
          throw new Error("无法读取待优化的回答，请返回问题库重试。");
        }
        setOptimization(data);
      } catch {
        setOptimizationError("无法读取待优化的回答，请返回问题库重试。");
      }
    }
    setReviewSession(id);
  }, []);
  if (reviewSession === undefined) return <p role="status" className="p-6 text-sm text-muted-foreground">{tr("正在打开聊天…", "Opening chat…")}</p>;
  return (
    <div className="-mx-3 -mt-4 flex min-h-0 flex-1 sm:-mx-6 sm:-mt-8 lg:-mb-8">
      <ConversationSidebar />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {optimizationError && <p role="alert" className="p-4 text-sm text-destructive">{optimizationError}</p>}
        <ChatContainer
          reviewSessionId={reviewSession}
          optimizationPrompt={optimization ? (optimization.pendingPrompt ?? buildAnswerOptimizationPrompt(optimization)) : null}
          optimizationProjectId={optimization?.projectId}
          optimizationQuestion={optimization?.question}
          optimizationScope={optimization?.projectId ? `${optimization.company || ""} ${optimization.position || ""}`.trim() : ""}
        />
      </div>
    </div>
  );
}
