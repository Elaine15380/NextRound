"use client";

import { useLanguage } from "@/lib/ui-language";

import { useEffect, useRef, useState } from "react";
import {
  MDXEditor, headingsPlugin, listsPlugin, quotePlugin, linkPlugin, imagePlugin,
  tablePlugin, codeBlockPlugin, thematicBreakPlugin, toolbarPlugin,
  UndoRedo, BoldItalicUnderlineToggles, ListsToggle, BlockTypeSelect, type MDXEditorMethods,
} from "@mdxeditor/editor";
import "@mdxeditor/editor/style.css";

export default function AnswerEditor({ value, onChange, label }: { value: string; onChange: (value: string) => void; label?: string }) {
  const tr = useLanguage();
  const [sourceFallback, setSourceFallback] = useState(false);
  const editorContainer = useRef<HTMLDivElement>(null);
  const editor = useRef<MDXEditorMethods>(null);
  const lastValue = useRef(value);
  useEffect(() => {
    if (value !== lastValue.current) {
      lastValue.current = value;
      editor.current?.setMarkdown(value);
    }
  }, [value]);
  useEffect(() => {
    const container = editorContainer.current;
    if (!container) return;
    const labelEditor = () => container.querySelector('[contenteditable="true"]')?.setAttribute("aria-label", label || tr("回答逐字稿", "Answer transcript"));
    labelEditor();
    const observer = new MutationObserver(labelEditor);
    observer.observe(container, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [sourceFallback, tr, label]);

  if (sourceFallback) return <div className="space-y-2">
    <p role="status" className="text-sm text-muted-foreground">{tr("这段内容暂时无法以可视方式编辑，已保留原文供修改。", "This content cannot be edited visually. The original text is available below.")}</p>
    <textarea aria-label={label || tr("回答逐字稿", "Answer transcript")} className="min-h-32 w-full resize-y rounded-md border border-input bg-transparent p-3 text-sm" value={value} onChange={(event) => onChange(event.target.value)} />
  </div>;

  return <div ref={editorContainer} className="nextround-editor rounded-md border border-input [&_.answer-editor-content]:min-h-28 [&_.answer-editor-content]:px-3 [&_.answer-editor-content]:py-2 [&_.answer-editor-content_ol]:list-decimal [&_.answer-editor-content_ol]:pl-6 [&_.answer-editor-content_ul]:list-disc [&_.answer-editor-content_ul]:pl-6">
    <MDXEditor
      ref={editor}
      markdown={value.replace(/\*\*([^\n*]*?\S)([ \t]+)\*\*/g, "**$1**$2")}
      trim={false}
      translation={(key, fallback, values) => {
        const labels: Record<string, string> = {
          "toolbar.undo": "撤销 {{shortcut}}", "toolbar.redo": "重做 {{shortcut}}",
          "toolbar.bold": "加粗", "toolbar.removeBold": "取消加粗",
          "toolbar.italic": "斜体", "toolbar.removeItalic": "取消斜体",
          "toolbar.bulletedList": "项目符号列表", "toolbar.numberedList": "编号列表",
          "toolbar.blockTypeSelect.placeholder": "段落样式", "toolbar.blockTypeSelect.selectBlockTypeTooltip": "选择段落样式",
          "toolbar.blockTypes.heading": "标题 {{level}}", "toolbar.blockTypes.paragraph": "正文", "toolbar.blockTypes.quote": "引用",
        };
        let text = tr(labels[key] || fallback, fallback);
        for (const [name, value] of Object.entries(values || {})) text = text.replaceAll(`{{${name}}}`, String(value));
        return text;
      }}
      contentEditableClassName="answer-editor-content"
      onChange={(markdown, initialNormalize) => { if (!initialNormalize) { lastValue.current = markdown; onChange(markdown); } }}
      onError={() => setSourceFallback(true)}
      plugins={[
        headingsPlugin(), listsPlugin(), quotePlugin(), linkPlugin(), imagePlugin(), tablePlugin(), codeBlockPlugin(), thematicBreakPlugin(),
        toolbarPlugin({ toolbarClassName: "nextround-editor-toolbar", toolbarContents: () => <><UndoRedo /><BoldItalicUnderlineToggles options={["Bold", "Italic"]} /><BlockTypeSelect /><ListsToggle /></> }),
      ]}
    />
  </div>;
}
