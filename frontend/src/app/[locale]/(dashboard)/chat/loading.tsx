import { getLocale } from "next-intl/server";

export default async function ChatLoading() {
  const locale = await getLocale();
  return <p role="status" className="p-6 text-sm text-muted-foreground">{locale === "zh" ? "正在打开聊天…" : "Opening chat…"}</p>;
}
