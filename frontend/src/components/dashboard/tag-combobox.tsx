"use client";

import { useId, useState } from "react";
import { useLanguage } from "@/lib/ui-language";

/** Comma-separated tags with fuzzy suggestions; preserves free text and hierarchical paths. */
export function TagCombobox({ label, value, onChange, tags }: { label: string; value: string; onChange: (value: string) => void; tags: string[] }) {
  const tr = useLanguage();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(-1);
  const parts = value.split(/[,，\n]/);
  const selected = parts.slice(0, -1).map((tag) => tag.trim().replace(/^#+/, "")).filter(Boolean);
  const query = (parts.at(-1) || "").trim().replace(/^#+/, "").toLocaleLowerCase();
  const suggestions = tags.filter((tag) => !selected.includes(tag) && tag.toLocaleLowerCase().includes(query));
  function choose(tag: string) {
    onChange([...new Set([...selected, tag])].join(", ") + ", ");
    setOpen(false); setIndex(-1);
  }
  return <div className="relative text-sm" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <label htmlFor={id}>{label}</label>
    <div className="mt-1 flex items-center rounded-md border border-input bg-background">
      <input id={id} role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={open && index >= 0 ? `${id}-${index}` : undefined} className="min-w-0 flex-1 bg-transparent px-3 py-2 outline-none" value={value} placeholder={tr("输入或选择标签，多个标签用逗号分隔", "Enter or select tags separated by commas")} onFocus={() => setOpen(true)} onChange={(event) => { onChange(event.target.value); setOpen(true); setIndex(-1); }} onKeyDown={(event) => {
        if (event.key === "ArrowDown" && suggestions.length) { event.preventDefault(); setOpen(true); setIndex((current) => Math.min(current + 1, suggestions.length - 1)); }
        else if (event.key === "ArrowUp" && suggestions.length) { event.preventDefault(); setIndex((current) => Math.max(current - 1, 0)); }
        else if (event.key === "Escape") { setOpen(false); setIndex(-1); }
        else if (event.key === "Enter" && open && index >= 0) { event.preventDefault(); choose(suggestions[index]!); }
      }}/><button type="button" aria-label={tr("展开已有标签", "Show existing tags")} className="px-3 text-muted-foreground" onMouseDown={(event) => event.preventDefault()} onClick={() => { setOpen((current) => !current); setIndex(-1); }}>▾</button>
    </div>
    {open && <div id={`${id}-list`} role="listbox" aria-label={tr("已有标签", "Existing tags")} className="absolute left-0 top-full z-20 mt-1 max-h-48 w-full overflow-y-auto rounded-md border border-border bg-popover p-1 text-xs shadow-lg">{suggestions.length ? suggestions.map((tag, position) => <button type="button" role="option" aria-selected={index === position} id={`${id}-${position}`} key={tag} className={`block w-full break-all rounded px-2 py-1.5 text-left hover:bg-muted ${index === position ? "bg-muted" : ""}`} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(tag)}>#{tag}</button>) : <p className="px-2 py-1.5 text-muted-foreground">{tr("没有匹配的已有标签，可输入新标签。", "No matching tags. Enter a new tag.")}</p>}</div>}
  </div>;
}
