"use client";

import type { ReactNode } from "react";
import { Bell, Palette, Shield, Slash, UserCircle } from "lucide-react";

import { ROUTES } from "@/lib/constants";
import { PageHeader } from "@/components/dashboard/page-header";
import { PageTabs, type PageTab } from "@/components/dashboard/page-tabs";
import { useLanguage } from "@/lib/ui-language";

const SETTINGS_TABS: PageTab[] = [
  { label: "Profile", href: ROUTES.SETTINGS_PROFILE, icon: UserCircle },
  { label: "Account", href: ROUTES.SETTINGS_ACCOUNT, icon: Shield },
  { label: "Slash commands", href: ROUTES.SETTINGS_SLASH_COMMANDS, icon: Slash },
  { label: "Notifications", href: ROUTES.SETTINGS_NOTIFICATIONS, icon: Bell },
  { label: "Appearance", href: ROUTES.SETTINGS_APPEARANCE, icon: Palette },
];

export default function SettingsLayout({ children }: { children: ReactNode }) {
  const tr = useLanguage();
  const labels: Record<string, string> = { Profile: "个人资料", Account: "账户", "Slash commands": "快捷命令", Notifications: "通知", Appearance: "外观" };
  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        eyebrow={tr("设置", "Settings")}
        title={tr("设置", "Settings")}
        description={tr("管理账户、外观、通知和快捷命令。", "Manage your account, appearance, notifications, and slash commands.")}
      />
      <PageTabs tabs={SETTINGS_TABS.map((tab) => ({ ...tab, label: tr(labels[tab.label] || tab.label, tab.label) }))} />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
