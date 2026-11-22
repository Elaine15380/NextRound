import { expect, it } from "vitest";
import { buildAnswerOptimizationPrompt } from "./answer-optimization-chat";

it("优化请求带入真实问题和回答，并要求不编造细节", () => {
  const prompt = buildAnswerOptimizationPrompt({ questionId: "q", question: "项目难点？", answer: "时间紧张", versionTitle: "基础版", selectedAnswerId: "", projectId: "", company: "", position: "", jobDescription: "", dirty: true });
  expect(prompt).toContain("项目难点？");
  expect(prompt).toContain("时间紧张");
  expect(prompt).toContain("不要添加未确认");
});
