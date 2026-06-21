"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  BookOpen,
  Brain,
  CheckCircle2,
  ChevronRight,
  History,
  Lock,
  MessageSquare,
  RotateCcw,
  Target,
  TrendingUp,
  AlertTriangle,
  Zap,
} from "lucide-react";
import { createClient } from "@/utils/supabase/client";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface WeakPoint {
  grammar_point: string;
  attempts: number;
  accuracy: number;
}

interface RecentAttempt {
  question_japanese: string;
  user_answer: string;
  is_correct: boolean;
  score: number;
  grammar_point: string;
  created_at: string;
}

interface ScenarioResponse {
  id: number;
  chapter_id: number;
  title: string;
  description: string;
  order_index: number;
  status: string;
  proficiency_score: number;
  total_attempts: number;
  correct_attempts: number;
}

interface ChapterDetail {
  id: number;
  number: number;
  title: string;
  description: string;
  grammar_points: string;
  cefr_level: string;
  status: string;
  proficiency_score: number;
  total_attempts: number;
  accuracy_rate: number;
  weak_grammar_points: WeakPoint[];
  recent_attempts: RecentAttempt[];
  scenarios: ScenarioResponse[];
  roadmap_nodes: RoadmapNode[];
}

interface RoadmapNode {
  type: "drill" | "conversation";
  status: "locked" | "available" | "completed" | "needs_retry";
  title: string;
  description: string | null;
  scenario_id: number | null;
  lesson_id: number | null;
  score: number | null;
  required_score: number | null;
  order_index: number;
  total_attempts: number;
}

const statusLabels: Record<string, { label: string; color: string }> = {
  locked: { label: "ロック中", color: "text-slate-400" },
  available: { label: "挑戦可能", color: "text-amber-500" },
  in_progress: { label: "学習中", color: "text-indigo-500" },
  mastered: { label: "マスター済", color: "text-emerald-500" },
};

const roadmapStatusConfig: Record<
  RoadmapNode["status"],
  { label: string; ring: string; node: string; text: string; line: string }
> = {
  locked: {
    label: "ロック中",
    ring: "ring-slate-200 dark:ring-slate-700",
    node: "bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500",
    text: "text-slate-400",
    line: "bg-slate-200 dark:bg-slate-700",
  },
  available: {
    label: "挑戦可能",
    ring: "ring-amber-200 dark:ring-amber-800",
    node: "bg-amber-400 text-white shadow-amber-400/30",
    text: "text-amber-600 dark:text-amber-300",
    line: "bg-amber-300 dark:bg-amber-700",
  },
  completed: {
    label: "完了",
    ring: "ring-emerald-200 dark:ring-emerald-800",
    node: "bg-emerald-500 text-white shadow-emerald-500/30",
    text: "text-emerald-600 dark:text-emerald-300",
    line: "bg-emerald-400 dark:bg-emerald-700",
  },
  needs_retry: {
    label: "再挑戦",
    ring: "ring-rose-200 dark:ring-rose-800",
    node: "bg-rose-500 text-white shadow-rose-500/30",
    text: "text-rose-600 dark:text-rose-300",
    line: "bg-rose-300 dark:bg-rose-700",
  },
};

export default function ChapterDetailPage() {
  const params = useParams();
  const chapterId = params.id as string;
  const [chapter, setChapter] = useState<ChapterDetail | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const fetchChapter = async () => {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        window.location.href = "/login";
        return;
      }

      try {
        const res = await fetch(`${API_URL}/api/chapters/${chapterId}`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        const data = await res.json();
        setChapter(data);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    fetchChapter();
  }, [chapterId]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-indigo-50 via-white to-purple-50 dark:from-slate-900 dark:via-slate-800 dark:to-indigo-950">
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col items-center gap-4">
          <Brain className="w-12 h-12 text-indigo-500 animate-bounce" />
          <p className="text-slate-400 font-medium">読み込み中...</p>
        </motion.div>
      </div>
    );
  }

  if (!chapter) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-indigo-50 via-white to-purple-50 dark:from-slate-900 dark:via-slate-800 dark:to-indigo-950">
        <p className="text-slate-500">章が見つかりませんでした。</p>
      </div>
    );
  }

  const grammarList = chapter.grammar_points.split(",").map((g) => g.trim());
  const statusInfo = statusLabels[chapter.status] || statusLabels.locked;
  const masteryProgress = Math.min(100, chapter.proficiency_score); // cap at 100
  const attemptsForMastery = Math.max(0, 10 - chapter.total_attempts);
  const scoreForMastery = Math.max(0, 80 - chapter.proficiency_score);

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-white to-purple-50 dark:from-slate-900 dark:via-slate-800 dark:to-indigo-950 px-4 py-8">
      <div className="max-w-4xl mx-auto">
        {/* Back navigation */}
        <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="mb-8">
          <Link href="/">
            <button className="flex items-center text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white transition-colors">
              <ArrowLeft className="w-5 h-5 mr-1" /> ダッシュボードへ戻る
            </button>
          </Link>
        </motion.div>

        {/* ── Chapter Header ────────────────────────────────────── */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="glass-panel rounded-3xl p-6 sm:p-8 mb-6 relative overflow-hidden"
        >
          <div className="absolute -right-6 -top-6 w-32 h-32 bg-indigo-500 opacity-5 rounded-full blur-2xl" />
          <div className="flex items-start justify-between mb-4">
            <div>
              <div className="flex items-center flex-wrap gap-2 sm:gap-3 mb-2">
                <span className="text-xs font-bold uppercase tracking-wider px-3 py-1 bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 rounded-full">
                  {chapter.cefr_level}
                </span>
                <span className={`text-xs font-semibold ${statusInfo.color}`}>{statusInfo.label}</span>
              </div>
              <h1 className="text-3xl font-extrabold text-slate-800 dark:text-white mb-2">
                第{chapter.number}章: {chapter.title}
              </h1>
              <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                {chapter.description}
              </p>
            </div>
          </div>

          {/* Grammar point tags */}
          <div className="flex flex-wrap gap-2 mt-4">
            {grammarList.map((gp) => (
              <span
                key={gp}
                className="text-xs font-medium px-3 py-1.5 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-full"
              >
                {gp}
              </span>
            ))}
          </div>
        </motion.div>

        {/* ── Stats Grid ────────────────────────────────────────── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 mb-6">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="glass-panel p-4 sm:p-5 rounded-2xl text-center"
          >
            <div className="relative w-16 h-16 mx-auto mb-3">
              <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64">
                <circle cx="32" cy="32" r="28" strokeWidth="5" fill="none" className="stroke-slate-100 dark:stroke-slate-700" />
                <circle
                  cx="32"
                  cy="32"
                  r="28"
                  strokeWidth="5"
                  fill="none"
                  strokeLinecap="round"
                  strokeDasharray={`${(masteryProgress / 100) * 175.9} 175.9`}
                  className={
                    chapter.status === "mastered"
                      ? "stroke-emerald-500"
                      : "stroke-indigo-500"
                  }
                />
              </svg>
              <span className="absolute inset-0 flex items-center justify-center text-lg font-bold text-slate-700 dark:text-white">
                {chapter.proficiency_score.toFixed(0)}
              </span>
            </div>
            <p className="text-xs text-slate-400">習熟度スコア</p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 }}
            className="glass-panel p-4 sm:p-5 rounded-2xl text-center"
          >
            <div className="w-16 h-16 mx-auto mb-3 flex items-center justify-center">
              <Target size={36} className="text-emerald-500" />
            </div>
            <p className="text-2xl font-bold text-slate-800 dark:text-white">{chapter.accuracy_rate.toFixed(1)}%</p>
            <p className="text-xs text-slate-400">正答率</p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="glass-panel p-4 sm:p-5 rounded-2xl text-center"
          >
            <div className="w-16 h-16 mx-auto mb-3 flex items-center justify-center">
              <BookOpen size={36} className="text-blue-500" />
            </div>
            <p className="text-2xl font-bold text-slate-800 dark:text-white">{chapter.total_attempts}</p>
            <p className="text-xs text-slate-400">解答した問題数</p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.25 }}
            className="glass-panel p-4 sm:p-5 rounded-2xl text-center"
          >
            <div className="w-16 h-16 mx-auto mb-3 flex items-center justify-center">
              <TrendingUp size={36} className={chapter.status === "mastered" ? "text-emerald-500" : "text-amber-500"} />
            </div>
            <p className="text-2xl font-bold text-slate-800 dark:text-white">
              {chapter.status === "mastered" ? "✅" : `残り${attemptsForMastery > 0 ? attemptsForMastery + "問" : scoreForMastery > 0 ? "スコア+" + scoreForMastery.toFixed(0) : "少し"}`}
            </p>
            <p className="text-xs text-slate-400">マスターまで</p>
          </motion.div>
        </div>

        {/* ── Chapter Roadmap ──────────────────────────────────────── */}
        <motion.div
           initial={{ opacity: 0, y: 20 }}
           animate={{ opacity: 1, y: 0 }}
           transition={{ delay: 0.28 }}
           className="mb-8"
        >
          <div className="flex items-center gap-2 mb-4">
            <TrendingUp size={20} className="text-indigo-500" />
            <h2 className="text-xl font-bold text-slate-800 dark:text-white">学習ロードマップ</h2>
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
            上から順番にレッスンを進め、最後にリアルタイム会話で80点以上を目指しましょう。
          </p>
          
          <div className="relative mx-auto max-w-2xl pb-2">
            <div className="absolute left-8 top-10 bottom-10 w-1 rounded-full bg-slate-200 dark:bg-slate-700 sm:left-1/2 sm:-translate-x-1/2" />
            {(chapter.roadmap_nodes || []).map((node, index) => {
              const config = roadmapStatusConfig[node.status] || roadmapStatusConfig.locked;
              const isLocked = node.status === "locked";
              const isConversation = node.type === "conversation";
              const href = isConversation
                ? `/conversation?chapter=${chapter.id}`
                : `/practice?chapter=${chapter.id}&scenario=${node.scenario_id}`;
              const ctaLabel = isLocked
                ? "ロック中"
                : node.status === "completed"
                ? isConversation
                  ? "もう一度話す"
                  : "復習する"
                : node.status === "needs_retry"
                ? "再挑戦する"
                : "開始する";
              const alignRight = index % 2 === 1;
              const Icon = isLocked
                ? Lock
                : node.status === "completed"
                ? CheckCircle2
                : node.status === "needs_retry"
                ? RotateCcw
                : isConversation
                ? MessageSquare
                : BookOpen;

              return (
                <motion.div
                  key={`${node.type}-${node.scenario_id ?? "conversation"}`}
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.32 + index * 0.08 }}
                  className="relative mb-6 flex items-center gap-4 sm:grid sm:grid-cols-[1fr_88px_1fr]"
                >
                  <div className="relative z-10 flex w-16 flex-shrink-0 justify-center sm:col-start-2 sm:row-start-1 sm:w-full">
                    {index > 0 && (
                      <div
                        className={`absolute -top-8 h-8 w-1 rounded-full ${config.line}`}
                        aria-hidden="true"
                      />
                    )}
                    <div className={`flex h-16 w-16 items-center justify-center rounded-full shadow-lg ring-8 ${config.ring} ${config.node}`}>
                      <Icon className="h-8 w-8" />
                    </div>
                  </div>

                  <div
                    className={`glass-panel flex-1 rounded-2xl p-5 transition-all ${
                      isLocked ? "opacity-60" : "hover:-translate-y-0.5 hover:shadow-lg"
                    } ${alignRight ? "sm:col-start-3" : "sm:col-start-1 sm:row-start-1"}`}
                  >
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${config.text} bg-white/60 dark:bg-slate-900/30`}>
                        {config.label}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        {isConversation ? "会話レッスン" : `Lesson ${index + 1}`}
                      </span>
                      {node.required_score !== null && (
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                          目標 {node.required_score.toFixed(0)}点
                        </span>
                      )}
                    </div>

                    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                      <div className="min-w-0">
                        <h3 className="text-lg font-extrabold text-slate-800 dark:text-white">
                          {node.title}
                        </h3>
                        <p className="mt-1 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                          {node.description}
                        </p>
                        <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-400">
                          {node.score !== null && <span>スコア {node.score.toFixed(0)}</span>}
                          <span>{node.total_attempts} 回挑戦</span>
                        </div>
                      </div>

                      {isLocked ? (
                        <button
                          disabled
                          className="inline-flex items-center justify-center gap-2 rounded-full bg-slate-200 px-5 py-2.5 text-sm font-bold text-slate-400 dark:bg-slate-700 dark:text-slate-500"
                        >
                          <Lock size={16} />
                          {ctaLabel}
                        </button>
                      ) : (
                        <Link href={href} className="shrink-0">
                          <button className="inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-indigo-600 to-purple-600 px-5 py-2.5 text-sm font-bold text-white shadow-md transition-all hover:-translate-y-0.5 hover:shadow-lg">
                            {isConversation ? <MessageSquare size={16} /> : <ChevronRight size={16} />}
                            {ctaLabel}
                          </button>
                        </Link>
                      )}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </motion.div>

        {/* ── Weak Points ──────────────────────────────────────── */}
        {chapter.weak_grammar_points.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
            className="glass-panel rounded-2xl p-5 sm:p-6 mb-6"
          >
            <div className="flex items-center gap-2 mb-4">
              <AlertTriangle size={18} className="text-orange-500" />
              <h3 className="font-bold text-slate-700 dark:text-slate-200">苦手な文法ポイント</h3>
            </div>
            <div className="space-y-4 sm:space-y-3">
              {chapter.weak_grammar_points.map((wp) => (
                <div key={wp.grammar_point} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-0">
                  <div className="flex items-center gap-2">
                    <Zap size={14} className="text-orange-500" />
                    <span className="font-medium text-slate-700 dark:text-slate-200">{wp.grammar_point}</span>
                    <span className="text-xs text-slate-400">({wp.attempts}問)</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="w-24 h-2 bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${wp.accuracy < 50 ? "bg-red-500" : "bg-orange-400"}`}
                        style={{ width: `${wp.accuracy}%` }}
                      />
                    </div>
                    <span className="text-sm font-medium text-slate-500 w-12 text-right">{wp.accuracy.toFixed(0)}%</span>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        )}

        {/* ── Lesson History Link ─────────────────────────────── */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.35 }}
          className="glass-panel rounded-2xl p-5 sm:p-6 mb-8"
        >
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <History size={18} className="text-indigo-500" />
                <h3 className="font-bold text-slate-700 dark:text-slate-200">過去のレッスンを復習する</h3>
              </div>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                これまでの解答・AIフィードバックをいつでも振り返れます。
              </p>
            </div>
            <Link href="/history" className="flex-shrink-0">
              <button className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white text-sm font-bold rounded-full shadow-md hover:shadow-lg transition-all hover:-translate-y-0.5">
                <ChevronRight size={16} />
                履歴を見る
              </button>
            </Link>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
