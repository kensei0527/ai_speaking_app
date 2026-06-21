"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Brain, MessageSquare, RotateCcw } from "lucide-react";
import { motion } from "framer-motion";
import LiveConversationModal from "@/components/LiveConversationModal";
import { createClient } from "@/utils/supabase/client";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface ChapterInfo {
  id: number;
  number: number;
  title: string;
}

interface ConversationLesson {
  lesson_id: number;
  chapter_id: number;
  required_score: number;
  status: string;
}

function getErrorMessage(payload: unknown, fallback: string) {
  if (!payload || typeof payload !== "object") return fallback;
  const detail = (payload as { detail?: unknown }).detail;
  if (typeof detail === "string") return detail;
  if (detail && typeof detail === "object" && "message" in detail) {
    const message = (detail as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return fallback;
}

function ConversationContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const chapterIdParam = searchParams.get("chapter");
  const chapterId = chapterIdParam ? Number(chapterIdParam) : NaN;

  const [chapter, setChapter] = useState<ChapterInfo | null>(null);
  const [lesson, setLesson] = useState<ConversationLesson | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const startedRef = useRef(false);

  useEffect(() => {
    if (!Number.isFinite(chapterId)) {
      setError("章が選択されていません。");
      setLoading(false);
      return;
    }
    if (startedRef.current) return;
    startedRef.current = true;

    const startConversation = async () => {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        window.location.href = "/login";
        return;
      }

      try {
        const chapterRes = await fetch(`${API_URL}/api/chapters/${chapterId}`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        const chapterData = await chapterRes.json().catch(() => ({}));
        if (!chapterRes.ok) {
          throw new Error(getErrorMessage(chapterData, "章を読み込めませんでした。"));
        }
        setChapter(chapterData);

        const lessonRes = await fetch(`${API_URL}/api/lessons/start-conversation`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${session.access_token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ chapter_id: chapterId }),
        });
        const lessonData = await lessonRes.json().catch(() => ({}));
        if (!lessonRes.ok) {
          throw new Error(getErrorMessage(lessonData, "会話レッスンを開始できませんでした。"));
        }
        setLesson(lessonData);
      } catch (err) {
        setError(err instanceof Error ? err.message : "会話レッスンを開始できませんでした。");
      } finally {
        setLoading(false);
      }
    };

    void startConversation();
  }, [chapterId]);

  const backHref = Number.isFinite(chapterId) ? `/chapters/${chapterId}` : "/";

  return (
    <main className="min-h-screen bg-gradient-to-br from-indigo-50 via-white to-purple-50 px-4 py-8 dark:from-slate-900 dark:via-slate-800 dark:to-indigo-950">
      <div className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-3xl flex-col">
        <Link href={backHref}>
          <button className="mb-8 flex items-center text-slate-500 transition-colors hover:text-slate-800 dark:text-slate-400 dark:hover:text-white">
            <ArrowLeft className="mr-1 h-5 w-5" />
            ロードマップへ戻る
          </button>
        </Link>

        <div className="flex flex-1 items-center justify-center">
          {loading && (
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              className="glass-panel flex flex-col items-center rounded-3xl p-10 text-center"
            >
              <Brain className="mb-4 h-14 w-14 animate-bounce text-indigo-500" />
              <h1 className="text-xl font-extrabold text-slate-800 dark:text-white">
                会話レッスンを準備中...
              </h1>
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                章末スピーキング実践を開始します。
              </p>
            </motion.div>
          )}

          {!loading && error && (
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              className="glass-panel max-w-md rounded-3xl p-8 text-center"
            >
              <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-100 text-rose-600 dark:bg-rose-900/30 dark:text-rose-300">
                <RotateCcw className="h-7 w-7" />
              </div>
              <h1 className="text-xl font-extrabold text-slate-800 dark:text-white">
                会話レッスンを開始できません
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                {error}
              </p>
              <Link href={backHref}>
                <button className="mt-6 inline-flex items-center justify-center gap-2 rounded-full bg-indigo-600 px-6 py-3 text-sm font-bold text-white shadow-md transition hover:bg-indigo-500">
                  <ArrowLeft className="h-4 w-4" />
                  ロードマップへ戻る
                </button>
              </Link>
            </motion.div>
          )}

          {!loading && !error && chapter && lesson && (
            <div className="glass-panel rounded-3xl p-8 text-center">
              <MessageSquare className="mx-auto mb-4 h-14 w-14 text-indigo-500" />
              <h1 className="text-2xl font-extrabold text-slate-800 dark:text-white">
                第{chapter.number}章: {chapter.title}
              </h1>
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                80点以上で章末会話クリアです。
              </p>
            </div>
          )}
        </div>
      </div>

      {chapter && lesson && (
        <LiveConversationModal
          isOpen
          onClose={() => router.push(`/chapters/${chapter.id}`)}
          chapterId={chapter.id}
          chapterTitle={chapter.title}
          lessonId={lesson.lesson_id}
        />
      )}
    </main>
  );
}

export default function ConversationPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-indigo-50 via-white to-purple-50 dark:from-slate-900 dark:via-slate-800 dark:to-indigo-950">
          <Brain className="h-12 w-12 animate-bounce text-indigo-500" />
        </main>
      }
    >
      <ConversationContent />
    </Suspense>
  );
}
