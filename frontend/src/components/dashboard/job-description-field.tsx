"use client";

import { useLanguage } from "@/lib/ui-language";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ClipboardEvent } from "react";
import { ImagePlus } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

const allowed: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

function StagedImage({ file, onRemove, disabled }: { file: File; onRemove: () => void; disabled: boolean }) {
  const tr = useLanguage();
  const [url, setUrl] = useState("");
  useEffect(() => { const value = URL.createObjectURL(file); setUrl(value); return () => URL.revokeObjectURL(value); }, [file]);
  return <div className="space-y-1 rounded-lg border border-border p-2">{url && <img src={url} alt={tr(`待保存的 JD 图片：${file.name}`, `Job description image pending save: ${file.name}`)} className="max-h-48 w-full rounded object-contain" />}<div className="flex items-center justify-between gap-2 text-xs"><span className="truncate">{file.name}</span><button type="button" className="shrink-0 underline" disabled={disabled} onClick={onRemove}>{tr("移除待保存图片", "Remove image")}</button></div></div>;
}

export function JobDescriptionField({ value, onChange, images, onImagesChange, disabled = false, hasSavedImages = false }: { value: string; onChange: (value: string) => void; images: File[]; onImagesChange: (images: File[]) => void; disabled?: boolean; hasSavedImages?: boolean }) {
  const tr = useLanguage();
  const inputId = useId();
  const pasteArea = useRef<HTMLDivElement>(null);
  const focusAfterPaste = useRef(false);
  const [error, setError] = useState("");
  const [showText, setShowText] = useState(false);
  const hasImages = hasSavedImages || images.length > 0;
  const textVisible = !hasImages || showText;
  useLayoutEffect(() => {
    if (!textVisible && focusAfterPaste.current) {
      pasteArea.current?.focus();
      focusAfterPaste.current = false;
    }
  }, [textVisible, images]);
  function addFiles(files: File[]): boolean {
    setError("");
    if (!files.length) { setError(tr("无法读取图片，请重试。", "Could not read the image. Try again.")); return false; }
    if (images.length + files.length > 5) { setError(tr("一次最多添加 5 张图片。", "Add no more than five images at a time.")); return false; }
    const normalized: File[] = [];
    for (const file of files) {
      const extension = allowed[file.type.toLowerCase()];
      if (!extension) { setError(tr("请使用 PNG、JPG、WEBP 或 GIF 图片。", "Use a PNG, JPG, WEBP or GIF image.")); return false; }
      if (!file.size || file.size > 10 * 1024 * 1024) { setError(tr("图片不能为空，且不能超过 10 MB。", "Images must not be empty or exceed 10 MB.")); return false; }
      normalized.push(/\.(png|jpe?g|webp|gif)$/i.test(file.name) ? file : new File([file], `pasted-jd.${extension}`, { type: file.type }));
    }
    onImagesChange([...images, ...normalized]);
    setShowText(false);
    return true;
  }
  function handlePaste(event: ClipboardEvent<HTMLDivElement>) {
    const items = Array.from(event.clipboardData.items || []);
    const imageItems = items.filter((item) => item.kind === "file" && item.type.startsWith("image/"));
    const itemFiles = imageItems.map((item) => item.getAsFile()).filter((file): file is File => file !== null);
    const files = itemFiles.length ? itemFiles : Array.from(event.clipboardData.files || []).filter((file) => file.type.startsWith("image/"));
    if (!imageItems.length && !files.length) return;
    event.preventDefault();
    if (!disabled) {
      focusAfterPaste.current = true;
      if (!addFiles(files)) focusAfterPaste.current = false;
    }
  }
  return <div className="mt-3 space-y-2" onPaste={handlePaste}>
    {textVisible && <><label className="block text-sm" htmlFor={inputId}>{tr("岗位描述（文字可选）", "Job description (text optional)")}</label>
    <textarea id={inputId} className="border-input placeholder:text-muted-foreground focus-visible:ring-ring w-full rounded-md border bg-transparent px-3 py-2 text-sm shadow-sm focus-visible:ring-1 focus-visible:outline-none" rows={5} maxLength={20000} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    </>}
    {hasImages && <button type="button" className="text-sm underline" onClick={() => setShowText(!showText)}>{textVisible ? tr("收起文字描述", "Collapse description") : value ? tr("查看或编辑文字描述", "View or edit description") : tr("补充文字描述", "Add description")}</button>}
    {!textVisible && <div ref={pasteArea} tabIndex={0} role="textbox" aria-label={tr("粘贴 JD 图片", "Paste job description image")} className="rounded-md border border-dashed border-border px-3 py-2 text-sm text-muted-foreground focus-visible:outline focus-visible:outline-2">{tr("点击此处后可继续粘贴 JD 图片", "Click here to paste another job description image")}</div>}
    <div className="flex flex-wrap items-center gap-3"><label className={`${buttonVariants({ variant: "outline", size: "sm" })} ${disabled ? "pointer-events-none opacity-50" : "cursor-pointer"}`}><ImagePlus size={15} />{tr("上传 JD 图片", "Upload JD image")}<input className="sr-only" type="file" multiple accept=".png,.jpg,.jpeg,.webp,.gif" disabled={disabled} onChange={(e) => { const files = Array.from(e.target.files || []); e.target.value = ""; if (files.length) addFiles(files); }} /></label><span className="text-xs text-muted-foreground">{textVisible ? tr("也可在上方输入框粘贴图片。", "You can also paste images above. ") : ""}{tr("每张不超过 10 MB，一次最多 5 张；保存后保留原图。", "Up to five images, 10 MB each. Original images are retained.")}</span></div>
    {images.length > 0 && <div className="grid gap-3 sm:grid-cols-2">{images.map((file, index) => <StagedImage key={`${file.name}-${file.lastModified}-${index}`} file={file} disabled={disabled} onRemove={() => onImagesChange(images.filter((_, i) => i !== index))} />)}</div>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}
