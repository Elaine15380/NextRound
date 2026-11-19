"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BriefcaseBusiness, Plus } from "lucide-react";

import { apiClient } from "@/lib/api-client";
import { ROUTES } from "@/lib/constants";

interface InterviewProject {
  id: string;
  company: string;
  position: string;
}

export function InterviewOverview() {
  const projects = useQuery({
    queryKey: ["interview", "recent-projects"],
    queryFn: () => apiClient.get<InterviewProject[]>("/interview/projects?limit=3"),
    staleTime: 0,
  });

  return (
    <section className="border-border bg-card rounded-xl border p-4 sm:p-5">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="bg-foreground/5 text-foreground flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
            <BriefcaseBusiness className="h-4 w-4" />
          </span>
          <div>
            <h2 className="font-display text-foreground text-base font-semibold">面试准备</h2>
            <p className="text-muted-foreground mt-0.5 text-xs">
              围绕岗位准备问题，并在面试后整理复盘。
            </p>
          </div>
        </div>
        <Link
          className="text-muted-foreground hover:text-foreground inline-flex shrink-0 items-center gap-1 text-xs"
          href={ROUTES.INTERVIEW}
        >
          打开工作台 <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      {projects.isLoading ? (
        <p className="text-muted-foreground text-sm">正在加载面试项目…</p>
      ) : projects.isError ? (
        <p className="text-muted-foreground text-sm">暂时无法读取面试项目，请稍后重试。</p>
      ) : projects.data?.length ? (
        <div className="grid gap-2 sm:grid-cols-3">
          {projects.data.map((project) => (
            <Link
              key={project.id}
              href={`${ROUTES.INTERVIEW}?view=projects&project=${encodeURIComponent(project.id)}`}
              className="border-border hover:border-foreground/30 hover:bg-accent/50 rounded-lg border p-3 transition-colors"
            >
              <p className="text-foreground truncate text-sm font-medium">{project.position}</p>
              <p className="text-muted-foreground mt-1 truncate text-xs">{project.company}</p>
            </Link>
          ))}
        </div>
      ) : (
        <div className="border-border rounded-lg border border-dashed p-4">
          <p className="text-muted-foreground text-sm">
            还没有面试项目。添加岗位后，可以在同一处准备和复盘。
          </p>
          <Link
            className="text-foreground mt-3 inline-flex items-center gap-1 text-xs font-medium hover:underline"
            href={`${ROUTES.INTERVIEW}?view=projects`}
          >
            <Plus className="h-3.5 w-3.5" /> 创建面试项目
          </Link>
        </div>
      )}
    </section>
  );
}
