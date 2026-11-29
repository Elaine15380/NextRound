import { describe, expect, it } from "vitest";
import { buildLocalizedPath, buildLocalizedUrl } from "./language-switcher";

describe("language paths", () => {
  it("switches between Chinese and English without changing the page", () => {
    expect(buildLocalizedPath("/interview", "en")).toBe("/en/interview");
    expect(buildLocalizedPath("/en/interview", "zh")).toBe("/interview");
    expect(buildLocalizedPath("/en/chat", "en")).toBe("/en/chat");
  });
  it("preserves filters and anchors", () => {
    expect(buildLocalizedUrl("/interview", "en", "?view=questions&project=1", "#question")).toBe("/en/interview?view=questions&project=1#question");
  });
});
