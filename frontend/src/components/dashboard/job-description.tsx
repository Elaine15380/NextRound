"use client";

import { useLanguage } from "@/lib/ui-language";

import { useCallback, useEffect, useState } from "react";
import { apiClient } from "@/lib/api-client";
import { buttonVariants } from "@/components/ui/button";
import { JobDescriptionField } from "./job-description-field";

type Project = { id: string; company: string; position: string; job_description: string; jd_ocr_pending?: boolean };
type JDImage = { id: string; filename: string; content_type: string };
export function JobDescription({ project, onSaved, onDirtyChange }: { project: Project; onSaved: (project: Project) => void; onDirtyChange: (dirty: boolean) => void }) {
  const tr = useLanguage();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(project.job_description);
  const [images, setImages] = useState<File[]>([]);
  const [savedImages, setSavedImages] = useState<JDImage[]>([]);
  const [imagesError, setImagesError] = useState("");
  const [imagesLoading, setImagesLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const dirty = editing && (draft !== project.job_description || images.length > 0);
  const loadImages = useCallback(async () => {
    setImagesLoading(true); setImagesError("");
    try { setSavedImages(await apiClient.get<JDImage[]>(`/interview/projects/${project.id}/jd-images`)); }
    catch { setImagesError(tr("无法读取 JD 图片，请稍后重试。", "Could not load job description images. Try again.")); }
    finally { setImagesLoading(false); }
  }, [project.id]);
  useEffect(() => { void loadImages(); }, [loadImages]);
  useEffect(() => { onDirtyChange(dirty); return () => onDirtyChange(false); }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  async function save() {
    setSaving(true); setError(""); setNotice("");
    try {
      const form = new FormData(); form.set("job_description", draft); images.forEach((image) => form.append("files", image));
      const updated = await apiClient.put<Project>(`/interview/projects/${project.id}/jd`, form);
      onSaved(updated); setDraft(updated.job_description); setImages([]); setEditing(false); setNotice(updated.jd_ocr_pending ? "岗位描述和图片已保存，但部分图片文字识别失败；使用岗位信息时会重试。" : "岗位描述和图片已保存。");
      await loadImages();
    } catch (e) { setError(e instanceof Error ? e.message : tr("保存失败，请重试。", "Save failed. Try again.")); }
    finally { setSaving(false); }
  }
  return <div className="pt-5">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{tr("岗位描述", "Job description")}</h3>{!editing && <button className={buttonVariants({ variant: "outline", size: "sm" })} onClick={() => { setDraft(project.job_description); setImages([]); setEditing(true); setNotice(""); }}>{tr("编辑 / 上传 JD 图片", "Edit / upload JD images")}</button>}</div>
    {imagesLoading && <p className="mt-2 text-xs text-muted-foreground">{tr("正在加载 JD 图片…", "Loading JD images…")}</p>}
    {imagesError && <p role="alert" className="mt-2 text-sm text-destructive">{imagesError} <button className="underline" onClick={() => void loadImages()}>{tr("重试", "Retry")}</button></p>}
    {savedImages.length > 0 && <div className="mt-3 grid gap-3 sm:grid-cols-2">{savedImages.map((image) => <a key={image.id} href={`/api/interview/projects/${project.id}/jd-images/${image.id}`} target="_blank" rel="noreferrer" title={tr("打开原图", "Open original image")}><img src={`/api/interview/projects/${project.id}/jd-images/${image.id}`} alt={`JD 图片：${image.filename}`} loading="lazy" decoding="async" className="max-h-80 w-full rounded-lg border border-border object-contain" /></a>)}</div>}
    {editing ? <><JobDescriptionField value={draft} onChange={(text) => { setDraft(text); setNotice(""); }} images={images} onImagesChange={setImages} hasSavedImages={savedImages.length > 0} disabled={saving} /><div className="mt-3 flex gap-2"><button className={buttonVariants()} disabled={saving || imagesLoading || !!imagesError || (!draft.trim() && !images.length && !savedImages.length) || !dirty} onClick={() => void save()}>{saving ? "正在保存…" : "保存岗位描述"}</button><button className={buttonVariants({ variant: "outline" })} disabled={saving} onClick={() => { if (dirty && !window.confirm("岗位描述或待保存图片有未保存的修改，确定放弃吗？")) return; setDraft(project.job_description); setImages([]); setEditing(false); setError(""); }}>{tr("取消", "Cancel")}</button></div></> : project.job_description ? <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-muted-foreground">{project.job_description}</p> : null}
    {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}{notice && <p role="status" className="mt-2 text-sm text-muted-foreground">{notice}</p>}
  </div>;
}
