import Link from "next/link";
import { ArrowRight, BookOpen, ClipboardCheck, Target } from "lucide-react";
import { getLocale } from "next-intl/server";
import { LanguageSwitcherIcon } from "@/components/language-switcher";

import { APP_NAME, ROUTES } from "@/lib/constants";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const zh = (await getLocale()) === "zh";
  const steps = [
    { icon: Target, title: zh ? "准备面试" : "Prepare for interviews", description: zh ? "结合岗位描述和你的简历，梳理值得准备的问题。" : "Prepare questions based on the role and your resume." },
    { icon: BookOpen, title: zh ? "积累回答" : "Build your answers", description: zh ? "打磨逐字稿，为不同岗位保存适合的回答版本。" : "Refine your answers and save versions for different roles." },
    { icon: ClipboardCheck, title: zh ? "面试复盘" : "Review interviews", description: zh ? "整理面试记录，回顾表现，持续完善问题库。" : "Review your interviews and improve your question bank." },
  ];
  return (
    <div className="bg-background text-foreground min-h-dvh lg:grid lg:grid-cols-[1.1fr_minmax(0,560px)]">
      <main id="main" className="theme-light bg-background text-foreground relative flex min-h-dvh flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between px-6 sm:px-10">
          <Link href={ROUTES.HOME} className="font-display text-foreground inline-flex items-center gap-2 text-base font-bold tracking-tight">
            <span aria-hidden className="bg-brand inline-block h-2.5 w-2.5 rounded-full" />
            {APP_NAME}
          </Link>
          <LanguageSwitcherIcon />
        </header>
        <div className="flex flex-1 items-center justify-center px-6 py-4 sm:px-10">
          <div className="w-full max-w-md">{children}</div>
        </div>
        <footer className="text-foreground/50 shrink-0 px-6 py-3 font-mono text-[11px] tracking-wider uppercase sm:px-10">
          © {new Date().getFullYear()} {APP_NAME}
        </footer>
      </main>
      <aside className="hidden p-4 lg:block">
        <div className="theme-dark bg-background text-foreground border-foreground/10 relative flex min-h-full flex-col justify-center overflow-hidden rounded-3xl border px-8 py-8 shadow-2xl xl:px-12">
          <div aria-hidden className="pointer-events-none absolute inset-0">
            <div className="bg-grid absolute inset-0 opacity-[0.45]" />
            <div className="bg-brand/[0.25] absolute -top-32 -right-20 h-96 w-96 rounded-full blur-[110px]" />
            <div className="bg-brand/[0.1] absolute -bottom-20 -left-10 h-72 w-80 rounded-full blur-[120px]" />
          </div>
          <div className="relative z-10 mx-auto w-full max-w-md">
            <p className="text-brand text-xs font-semibold tracking-[0.2em] uppercase">{zh ? "你的面试助手" : "Your interview companion"}</p>
            <h2 className="mt-4 text-4xl leading-tight font-semibold tracking-tight xl:text-5xl">{zh ? <>每一次面试，<br />都更有准备。</> : <>Be ready for<br />your next interview.</>}</h2>
            <p className="text-foreground/65 mt-4 text-sm leading-relaxed">{zh ? "从了解岗位到面试复盘，把你的经历和每次练习积累成下一次的底气。" : "Turn your experience and every practice session into confidence for your next interview."}</p>
            <div className="mt-7 space-y-3">
              {steps.map(({ icon: Icon, title, description }, index) => (
                <div key={title} className="border-foreground/10 bg-card/35 flex items-start gap-4 rounded-2xl border p-4">
                  <span className="bg-brand/15 text-brand flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"><Icon size={18} aria-hidden /></span>
                  <div><p className="text-sm font-semibold"><span className="text-brand/70 mr-2 font-mono text-xs">0{index + 1}</span>{title}</p><p className="text-foreground/60 mt-1 text-xs leading-relaxed">{description}</p></div>
                </div>
              ))}
            </div>
            <p className="text-foreground/50 mt-6 flex items-center gap-2 text-xs">{zh ? "为下一轮，准备得更从容" : "Prepare for your next round with confidence"} <ArrowRight size={14} aria-hidden /></p>
          </div>
        </div>
      </aside>
    </div>
  );
}
