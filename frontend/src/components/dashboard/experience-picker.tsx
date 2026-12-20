"use client";

import { useState } from "react";
import { useLanguage } from "@/lib/ui-language";

export type Experience = { id: string; name: string; description: string; resume_ids: string[]; material_ids: string[]; resumes?: { id: string; title: string }[]; materials?: { id: string; title: string }[] };

export function ExperiencePicker({ experiences, value, onChange, disabled = false }: {
  experiences: Experience[]; value: string[]; onChange: (ids: string[]) => void; disabled?: boolean;
}) {
  const tr = useLanguage();
  const [query, setQuery] = useState("");
  const visible = experiences.filter((item) => item.name.toLowerCase().includes(query.trim().toLowerCase()));
  const allSelected = experiences.length > 0 && experiences.every((item) => value.includes(item.id));
  return <fieldset disabled={disabled} className="min-w-0 space-y-2">
    <legend className="sr-only">{tr("关联项目经历", "Link experiences")}</legend>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span aria-hidden="true" className="text-sm font-semibold">{tr("关联项目经历", "Link experiences")}</span>
      <input aria-label={tr("搜索项目经历", "Search experiences")} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tr("搜索项目经历", "Search experiences")} className="min-w-0 rounded-md border border-input bg-background px-2 py-1 text-sm" />
      <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" aria-label={tr("全选项目经历", "Select all experiences")} disabled={!experiences.length} checked={allSelected} ref={(element) => { if (element) element.indeterminate = experiences.some((item) => value.includes(item.id)) && !allSelected; }} onChange={() => onChange(allSelected ? [] : experiences.map((item) => item.id))} />{tr("全选", "Select all")}</label>
    </div>
    <div className="flex flex-wrap gap-3">{visible.map((item) => <label key={item.id} className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={value.includes(item.id)} onChange={(event) => onChange(event.target.checked ? [...value, item.id] : value.filter((id) => id !== item.id))} />{item.name}</label>)}</div>
    {!experiences.length && <p className="text-sm text-muted-foreground">{tr("还没有项目经历，请先新建。", "Create an experience first.")}</p>}
    {experiences.length > 0 && !visible.length && <p className="text-sm text-muted-foreground">{tr("没有匹配的项目经历。", "No matching experiences.")}</p>}
  </fieldset>;
}
