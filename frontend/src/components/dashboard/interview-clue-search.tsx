"use client";

import { useState } from "react";
import { ExternalLink, Search } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { buttonVariants } from "@/components/ui/button";

type Source = { url: string; title: string; snippet: string };
const secondary = buttonVariants({ variant: "outline" });

export function InterviewClueSearch({ projectId, disabled }: { projectId: string; disabled: boolean }) {
  const [clues, setClues] = useState<Source[]>([]);
  const [searched, setSearched] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  async function search() {
    setWorking(true); setError("");
    try {
      const result = await apiClient.post<{ sources: Source[] }>(`/interview/projects/${projectId}/search-clues`, { limit: 20 });
      setClues(result.sources); setSearched(true);
    } catch (e) { setError(e instanceof Error ? e.message : "搜索面经失败，请稍后重试。"); }
    finally { setWorking(false); }
  }

  return <>
    <button type="button" className={secondary} disabled={disabled || working} onClick={() => void search()}><Search size={15} />{working ? "正在检索…" : "检索面经"}</button>
    {(searched || error) && <div className="w-full space-y-2 pt-2">
      <p className="text-xs text-muted-foreground">搜索引擎根据公司和岗位查找全网线索；结果可能不完整，请打开来源核实。</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {searched && <div className="space-y-2"><h5 className="text-sm font-medium">搜索结果</h5>{clues.length ? <div className="max-h-96 space-y-2 overflow-y-auto">{clues.map((source, index) => <div key={`${source.url}-${index}`} className="rounded-lg border border-border p-3 text-sm"><a className="break-all font-medium underline" href={source.url} target="_blank" rel="noreferrer">{source.title || "查看来源"} <ExternalLink size={13} className="inline" /></a>{source.snippet && <p className="mt-2 text-xs text-muted-foreground">{source.snippet}</p>}</div>)}</div> : <p className="text-sm text-muted-foreground">未找到面经线索，可以稍后重试。</p>}</div>}
    </div>}
  </>;
}
