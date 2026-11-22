"use client";

import { useEffect, useRef, useState } from "react";
import { apiClient, ApiError } from "@/lib/api-client";
import { buttonVariants } from "@/components/ui/button";

type SearchResult = { id: string; sources: { url: string; title: string; snippet: string }[]; questions: { questions: { question: string; matching_source_count: number; evidence: { source_index: number; quote: string }[] }[] }; message: string };
type Status = { logged_in: boolean; ready: boolean; stage: string };
type Qrcode = { logged_in: boolean; stage: string; image: string; expires_at: string };
const secondary = buttonVariants({ variant: "outline", size: "sm" });
const actionButton = buttonVariants({ variant: "outline" });

export function XiaohongshuSearch({ projectId, disabled, onResult }: { projectId: string; disabled: boolean; onResult: (result: SearchResult) => void }) {
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [connected, setConnected] = useState(false);
  const [qr, setQr] = useState("");
  const [stage, setStage] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [loginHint, setLoginHint] = useState("");
  const [limit, setLimit] = useState(5);
  async function connect() {
    setWorking(true); setError(""); setLoginHint("");
    try {
      const status = await apiClient.post<Status>("/interview/xiaohongshu/status");
      if (status.logged_in && status.ready) { setConnected(true); setQr(""); setStage(""); return; }
      const data = await apiClient.post<Qrcode>("/interview/xiaohongshu/qrcode");
      setStage(data.stage); setQr(data.image); setConnected(data.logged_in);
      if (qr && !data.logged_in && data.stage === "login_qrcode") setLoginHint("尚未检测到扫码成功，请使用小红书 App 扫描当前页面的二维码，并在手机上确认。");
      if (!data.image && !data.logged_in && !["waiting_confirmation", "verifying"].includes(data.stage)) setError("暂时无法获取登录二维码，请稍后重试。");
    } catch (e) { setError(e instanceof Error ? e.message : "无法连接小红书，请稍后重试。"); }
    finally { setWorking(false); }
  }
  async function refreshQr() {
    setWorking(true); setError(""); setLoginHint(""); setQr("");
    try {
      const data = await apiClient.post<Qrcode>("/interview/xiaohongshu/refresh");
      setStage(data.stage); setQr(data.image); setConnected(data.logged_in);
      if (!data.image && !data.logged_in && !["waiting_confirmation", "verifying"].includes(data.stage)) setError("暂时无法获取新的二维码，请稍后重试。");
    } catch (e) { setError(e instanceof Error ? e.message : "无法刷新二维码，请稍后重试。"); }
    finally { setWorking(false); }
  }
  async function search() {
    setWorking(true); setError("");
    try { const result = await apiClient.post<SearchResult>(`/interview/projects/${projectId}/xiaohongshu-search`, { limit }); if (active.current) onResult(result); }
    catch (e) { if (e instanceof ApiError && e.status === 409) setConnected(false); setError(e instanceof Error ? e.message : "小红书面经检索失败，请稍后重试。"); }
    finally { setWorking(false); }
  }
  return <>
    {!connected ? <button type="button" className={actionButton} disabled={disabled || working} onClick={() => void connect()}>{working ? "正在连接…" : qr ? "已扫码，检查登录" : "连接小红书"}</button> : <div className="flex flex-wrap items-center gap-3"><button type="button" className={actionButton} disabled={disabled || working} onClick={() => void search()}>{working ? "正在检索并整理…" : "检索小红书面经"}</button><label className="text-sm">最多读取笔记 <select className="ml-1 rounded-md border border-input bg-transparent px-2 py-1 text-sm" value={limit} disabled={working || disabled} onChange={(e) => setLimit(Number(e.target.value))}><option value={5}>5 条</option><option value={10}>10 条</option><option value={20}>20 条</option></select></label></div>}
    {(qr || stage || loginHint || connected || error) && <div className="w-full space-y-3">
    {qr && !connected && <div className="space-y-2"><button type="button" className={secondary} disabled={disabled || working} onClick={() => void refreshQr()}>刷新二维码</button><p className="text-sm">{stage === "device_verification" ? "请扫描设备验证二维码，并在手机上确认。" : "请使用小红书 App 扫码并在手机确认，然后点击“已扫码，检查登录”。"}</p><p className="text-xs text-muted-foreground">此处无需输入短信验证码，请不要将验证码发送到聊天中。</p><img src={`data:image/png;base64,${qr}`} alt="小红书登录二维码" className="h-48 w-48 rounded border border-border bg-white" /></div>}
    {!qr && !connected && ["waiting_confirmation", "verifying"].includes(stage) && <p className="text-sm text-muted-foreground">{stage === "waiting_confirmation" ? "请在手机上确认登录。" : "正在验证登录，请稍后点击检查登录。"}</p>}
    {loginHint && <p role="status" className="text-sm text-muted-foreground">{loginHint}</p>}
    {connected && <p className="text-xs text-muted-foreground">检索可能需要数分钟；整理笔记文字会调用模型并可能产生费用，读取越多耗时及费用可能越高。图片和视频内容暂不识别。</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>}
  </>;
}
