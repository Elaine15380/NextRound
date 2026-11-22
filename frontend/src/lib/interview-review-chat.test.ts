import { expect, it } from "vitest";
import { buildInterviewReviewPrompt } from "./interview-review-chat";

it("复盘对话带入岗位及已确认问答，并要求不编造", () => {
  const prompt = buildInterviewReviewPrompt({ company: "示例公司", position: "产品", job_description: "岗位描述" }, [{ question: "做过什么？", answer: "做过调研。", uncertainty: "方式待核实" }]);
  expect(prompt).toContain("示例公司 / 产品");
  expect(prompt).toContain("做过调研。");
  expect(prompt).toContain("方式待核实");
  expect(prompt).toContain("不要编造");
});
