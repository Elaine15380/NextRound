type ConfirmedPair = { question: string; answer: string; uncertainty: string };
type ReviewProject = { company: string; position: string; job_description: string };

export function buildInterviewReviewPrompt(project: ReviewProject, pairs: ConfirmedPair[]): string {
  return `请基于以下已确认的面试问答，对整场面试进行复盘。总结表现、逐题给出可操作的改进建议，并指出需要我补充的信息。只依据提供的内容，不要编造经历或结果。\n\n岗位：${project.company} / ${project.position}\n岗位描述：${project.job_description || "未提供文字版岗位描述"}\n\n已确认问答：\n${pairs.map((pair, i) => `${i + 1}. 问题：${pair.question}\n回答：${pair.answer}${pair.uncertainty ? `\n待确认：${pair.uncertainty}` : ""}`).join("\n\n")}`;
}
