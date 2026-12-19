export const ANSWER_OPTIMIZATION_KEY = "nextround_answer_optimization";
export const ANSWER_DRAFT_KEY = "nextround_answer_draft";

export type AnswerOptimization = {
  questionId: string;
  question: string;
  answer: string;
  versionTitle: string;
  selectedAnswerId: string;
  projectId: string;
  company: string;
  position: string;
  jobDescription: string;
  dirty: boolean;
  pendingPrompt?: string;
};

export function buildAnswerOptimizationPrompt(data: AnswerOptimization): string {
  return "请帮我优化下面的面试回答，并列出使用的资料名称。\n" + JSON.stringify({ 问题: data.question, 回答: data.answer, 公司: data.company, 岗位: data.position }, null, 2);
}

/** Read the edited question, including when the user adds instructions after the JSON. */
export function editedOptimizationQuestion(content: string): string | undefined {
  const start = content.indexOf("\n{");
  if (start < 0) return undefined;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start + 1; index < content.length; index++) {
    const char = content[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) {
      try {
        const data = JSON.parse(content.slice(start + 1, index + 1));
        return typeof data.问题 === "string" && data.问题.trim() ? data.问题 : undefined;
      } catch { return undefined; }
    }
  }
  return undefined;
}
