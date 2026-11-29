"use client";

import { useEffect, useRef, useState } from "react";
import {
  MDXEditor, headingsPlugin, listsPlugin, quotePlugin, linkPlugin, imagePlugin,
  tablePlugin, codeBlockPlugin, thematicBreakPlugin, toolbarPlugin,
  UndoRedo, BoldItalicUnderlineToggles, ListsToggle, BlockTypeSelect,
} from "@mdxeditor/editor";
import "@mdxeditor/editor/style.css";

export default function AnswerEditor({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [sourceFallback, setSourceFallback] = useState(false);
  const editorContainer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = editorContainer.current;
    if (!container) return;
    const labelEditor = () => container.querySelector('[contenteditable="true"]')?.setAttribute("aria-label", "回答逐字稿");
    labelEditor();
    const observer = new MutationObserver(labelEditor);
    observer.observe(container, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [sourceFallback]);

  if (sourceFallback) return <div className="space-y-2">
    <p role="status" className="text-sm text-muted-foreground">这段内容暂时无法以可视方式编辑，已保留原文供修改。</p>
    <textarea aria-label="回答逐字稿" className="min-h-32 w-full resize-y rounded-md border border-input bg-transparent p-3 text-sm" value={value} onChange={(event) => onChange(event.target.value)} />
  </div>;

  return <div ref={editorContainer} className="rounded-md border border-input [&_.answer-editor-content]:min-h-28 [&_.answer-editor-content]:px-3 [&_.answer-editor-content]:py-2 [&_.answer-editor-content_ol]:list-decimal [&_.answer-editor-content_ol]:pl-6 [&_.answer-editor-content_ul]:list-disc [&_.answer-editor-content_ul]:pl-6">
    <MDXEditor
      markdown={value.replace(/\*\*([^\n*]*?\S)([ \t]+)\*\*/g, "**$1**$2")}
      trim={false}
      contentEditableClassName="answer-editor-content"
      onChange={(markdown, initialNormalize) => { if (!initialNormalize) onChange(markdown); }}
      onError={() => setSourceFallback(true)}
      plugins={[
        headingsPlugin(), listsPlugin(), quotePlugin(), linkPlugin(), imagePlugin(), tablePlugin(), codeBlockPlugin(), thematicBreakPlugin(),
        toolbarPlugin({ toolbarContents: () => <><UndoRedo /><BoldItalicUnderlineToggles options={["Bold", "Italic"]} /><BlockTypeSelect /><ListsToggle /></> }),
      ]}
    />
  </div>;
}
