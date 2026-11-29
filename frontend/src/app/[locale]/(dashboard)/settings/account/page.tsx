"use client";

import { useLanguage } from "@/lib/ui-language";

import { useState } from "react";
import { AlertTriangle, Lock } from "lucide-react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  FormField,
  Input,
} from "@/components/ui";
import { SectionCard } from "@/components/settings/settings-section";
import { useAuth } from "@/hooks";
import { apiClient, ApiError } from "@/lib/api-client";

export default function AccountSettingsPage() {
  const tr = useLanguage();
  const { user, logout } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const handleChangePassword = async () => {
    if (newPassword.length < 8) {
      toast.error("New password must be at least 8 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error(tr("两次密码不一致", "Passwords do not match"));
      return;
    }
    setSaving(true);
    try {
      await apiClient.post("/auth/password/change", {
        current_password: currentPassword,
        new_password: newPassword,
      });
      toast.success(tr("密码已更新", "Password updated"));
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      // Backend may not have this endpoint yet — surface a helpful message.
      if (err instanceof ApiError && err.status === 404) {
        toast.error("Password change requires backend wiring (POST /auth/password/change).");
      } else {
        toast.error(err instanceof ApiError ? err.message : "Failed to update password");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!user) return;
    setDeleting(true);
    try {
      await apiClient.delete(`/users/${user.id}`);
      toast.success(tr("账户已删除", "Account deleted"));
      logout();
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        toast.error(tr("未启用自助删除，请联系支持人员。", "Self-delete not enabled. Contact support."));
      } else {
        toast.error(err instanceof ApiError ? err.message : "Failed to delete account");
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionCard
        title={tr("修改密码", "Change password")}
        description={tr("使用不少于 8 位、包含大小写字母和数字的独立密码。", "Use a strong, unique password — 8+ characters, mixed case, numbers.")}
        action={
          <Button
            onClick={handleChangePassword}
            disabled={saving || !currentPassword || !newPassword}
            size="sm"
          >
            {saving ? "Saving…" : "Update password"}
          </Button>
        }
      >
        <div className="space-y-4">
          <FormField label={tr("当前密码", "Current password")} htmlFor="current-pw">
            <Input
              id="current-pw"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
            />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label={tr("新密码", "New password")} htmlFor="new-pw">
              <Input
                id="new-pw"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
              />
            </FormField>
            <FormField label={tr("确认新密码", "Confirm new password")} htmlFor="confirm-pw">
              <Input
                id="confirm-pw"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
              />
            </FormField>
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title={tr("退出所有设备", "Sign out everywhere")}
        description={tr("撤销所有活跃会话，包括当前设备，并立即退出。", "Revoke every active session including this one. You'll be signed out immediately.")}
      >
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" size="sm">
              <Lock className="mr-2 h-3.5 w-3.5" />
              {tr("退出所有设备", "Sign out everywhere")}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{tr("退出所有设备？", "Sign out from all devices?")}</AlertDialogTitle>
              <AlertDialogDescription>
                {tr("将撤销所有活跃会话，包括当前设备。", "This revokes every active session and signs you out of this device too.")}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{tr("取消", "Cancel")}</AlertDialogCancel>
              <AlertDialogAction
                onClick={async () => {
                  try {
                    await apiClient.delete("/sessions");
                    toast.success(tr("已退出所有设备", "Signed out from all devices"));
                    logout();
                  } catch {
                    toast.error(tr("退出所有设备失败", "Failed to sign out everywhere"));
                  }
                }}
              >
                {tr("退出所有设备", "Sign out everywhere")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SectionCard>

      <SectionCard
        title={tr("删除账户", "Delete account")}
        description={tr("永久删除账户、对话和上传数据。此操作无法撤销。", "Permanently remove your account, conversations, and uploaded data. This can't be undone.")}
      >
        <div className="border-border bg-muted flex items-start gap-3 rounded-xl border p-4">
          <span className="bg-card border-border text-muted-foreground flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border">
            <AlertTriangle className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-foreground text-sm font-semibold">{tr("此操作无法撤销", "This is irreversible")}</p>
            <p className="text-muted-foreground mt-0.5 text-xs leading-relaxed">
              {tr("所有对话、知识库内容、API 密钥和个人数据将被永久删除，活跃订阅将被取消。", "All conversations, knowledge base contents, API keys, and personal data will be permanently deleted. Active subscriptions will be canceled.")}
            </p>
          </div>
        </div>
        <div className="mt-4">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="destructive" size="sm">
                {tr("删除我的账户", "Delete my account")}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{tr("删除你的账户？", "Delete your account?")}</AlertDialogTitle>
                <AlertDialogDescription>
                  {tr("你的对话、知识库内容、API 密钥及所有个人数据将被永久删除，活跃订阅将被取消。此操作不可撤销。", "Your conversations, knowledge base contents, API keys, and all personal data will be permanently deleted. Active subscriptions will be canceled. This cannot be undone.")}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{tr("取消", "Cancel")}</AlertDialogCancel>
                <AlertDialogAction
                  disabled={deleting}
                  onClick={handleDeleteAccount}
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                >
                  {deleting ? "Deleting…" : "Yes, delete my account"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </SectionCard>
    </div>
  );
}
