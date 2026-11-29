"use client";

import { useLanguage } from "@/lib/ui-language";

import { SlashCommandsManager } from "@/components/settings/slash-commands-manager";

export default function SlashCommandsSettingsPage() {
  const tr = useLanguage();
  return (
    <div className="space-y-6">
      <section className="border-border bg-card rounded-xl border">
        <header className="border-border border-b px-5 py-4">
          <h2 className="text-foreground text-sm font-semibold">{tr("快捷命令", "Slash commands")}</h2>
          <p className="text-muted-foreground mt-1 text-xs">
            {tr("自定义聊天中的快捷命令：停用内置命令，或创建自己的快捷提示。", "Customize chat commands, disable built-in commands, or create your own quick prompts.")}
          </p>
        </header>
        <div className="px-5 py-5">
          <SlashCommandsManager />
        </div>
      </section>
    </div>
  );
}
