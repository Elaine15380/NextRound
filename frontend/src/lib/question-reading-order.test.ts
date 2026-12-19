import { describe, expect, it } from "vitest";
import { buildQuestionOccurrences } from "./question-reading-order";

describe("question reading order", () => {
  const untagged = "\0untagged";
  const questions = [
    { id: "q2", tags: ["甲/二", "乙"] },
    { id: "q1", tags: ["甲/一"] },
    { id: "q3", tags: ["甲"] },
    { id: "q4", tags: [] },
  ];
  const tags = ["甲", "甲/一", "甲/二", "乙"];

  it("follows tag hierarchy and question order, including repeated questions and untagged", () => {
    expect(buildQuestionOccurrences(questions, tags, "", untagged).map(({ question, tag }) => [tag, question.id])).toEqual([
      ["甲", "q3"], ["甲/一", "q1"], ["甲/二", "q2"], ["乙", "q2"], [untagged, "q4"],
    ]);
  });

  it("limits each occurrence to the selected tag subtree", () => {
    expect(buildQuestionOccurrences(questions, tags, "甲", untagged).map(({ question, tag }) => [tag, question.id])).toEqual([
      ["甲", "q3"], ["甲/一", "q1"], ["甲/二", "q2"],
    ]);
    expect(buildQuestionOccurrences(questions, tags, untagged, untagged).map(({ question }) => question.id)).toEqual(["q4"]);
  });
});
