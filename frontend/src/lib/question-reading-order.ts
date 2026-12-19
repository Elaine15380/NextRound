/** One question can appear once under each of its tags in the outline. */
export type QuestionOccurrence<T> = { question: T; tag: string };

export function questionOccurrenceKey(tag: string, id: string): string {
  return JSON.stringify([tag, id]);
}

export function buildQuestionOccurrences<T extends { id: string; tags?: string[] }>(
  questions: T[], orderedTags: string[], selectedTag: string, untagged: string,
): QuestionOccurrence<T>[] {
  const groups = new Map<string, T[]>();
  for (const question of questions) {
    for (const tag of new Set(question.tags ?? [])) {
      const group = groups.get(tag) ?? [];
      group.push(question);
      groups.set(tag, group);
    }
  }
  const results: QuestionOccurrence<T>[] = [];
  if (selectedTag !== untagged) {
    for (const tag of orderedTags) {
      if (selectedTag && tag !== selectedTag && !tag.startsWith(`${selectedTag}/`)) continue;
      for (const question of groups.get(tag) ?? []) results.push({ question, tag });
    }
  }
  if (!selectedTag || selectedTag === untagged) {
    for (const question of questions) {
      if (!(question.tags ?? []).length) results.push({ question, tag: untagged });
    }
  }
  return results;
}
