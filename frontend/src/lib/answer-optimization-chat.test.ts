import { describe, expect, it } from "vitest";
import { editedOptimizationQuestion } from "./answer-optimization-chat";

describe("edited optimization input", () => {
  it("uses the edited question when further instructions follow the JSON", () => {
    const input = '请帮我优化下面的面试回答\n{"问题":"新问题","回答":"包含 } 和 \\\"引号\\\""}\n请更自然。';
    expect(editedOptimizationQuestion(input)).toBe("新问题");
  });

  it("does not reuse an earlier question when the input is free-form or invalid", () => {
    expect(editedOptimizationQuestion("请回答另一个问题")).toBeUndefined();
    expect(editedOptimizationQuestion('请求\n{"问题":')).toBeUndefined();
  });
});
