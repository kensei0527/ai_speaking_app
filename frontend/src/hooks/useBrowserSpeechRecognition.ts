"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

const RESTART_DELAY_MS = 750;
const FINAL_TRANSCRIPT_COMMIT_DELAY_MS = 1600;

interface UseBrowserSpeechRecognitionOptions {
  lang?: string;
  onFinalTranscript: (text: string) => void;
}

function getSpeechRecognitionConstructor() {
  if (typeof window === "undefined") return undefined;
  return window.SpeechRecognition ?? window.webkitSpeechRecognition;
}

function subscribeToSpeechSupport() {
  return () => {};
}

function getSpeechSupportSnapshot() {
  return Boolean(getSpeechRecognitionConstructor());
}

function getSpeechSupportServerSnapshot() {
  return false;
}

function getSpeechErrorMessage(error: string) {
  switch (error) {
    case "not-allowed":
    case "service-not-allowed":
      return "マイクの使用が許可されませんでした。";
    case "audio-capture":
      return "マイクを検出できませんでした。";
    case "network":
      return "音声認識の接続に失敗しました。";
    case "language-not-supported":
      return "この言語の音声認識に対応していません。";
    default:
      return "音声入力を開始できませんでした。";
  }
}

export function useBrowserSpeechRecognition({
  lang = "en-US",
  onFinalTranscript,
}: UseBrowserSpeechRecognitionOptions) {
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const wantsListeningRef = useRef(false);
  const listeningRef = useRef(false);
  const restartTimerRef = useRef<number | null>(null);
  const finalCommitTimerRef = useRef<number | null>(null);
  const finalTranscriptBufferRef = useRef("");
  const requestStartRef = useRef<() => void>(() => {});
  const onFinalTranscriptRef = useRef(onFinalTranscript);

  const supported = useSyncExternalStore(
    subscribeToSpeechSupport,
    getSpeechSupportSnapshot,
    getSpeechSupportServerSnapshot
  );
  const [listening, setListeningState] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    onFinalTranscriptRef.current = onFinalTranscript;
  }, [onFinalTranscript]);

  const setListening = useCallback((next: boolean) => {
    listeningRef.current = next;
    setListeningState(next);
  }, []);

  const resetInterim = useCallback(() => {
    setInterimTranscript("");
  }, []);

  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);

  const clearFinalCommitTimer = useCallback(() => {
    if (finalCommitTimerRef.current !== null) {
      window.clearTimeout(finalCommitTimerRef.current);
      finalCommitTimerRef.current = null;
    }
  }, []);

  const flushFinalTranscript = useCallback(() => {
    clearFinalCommitTimer();

    const cleanedTranscript = finalTranscriptBufferRef.current.trim();
    finalTranscriptBufferRef.current = "";
    setInterimTranscript("");

    if (cleanedTranscript) {
      onFinalTranscriptRef.current(cleanedTranscript);
    }

    return cleanedTranscript;
  }, [clearFinalCommitTimer]);

  const queueFinalTranscript = useCallback(
    (text: string) => {
      const cleanedText = text.trim();
      if (!cleanedText) return;

      finalTranscriptBufferRef.current = finalTranscriptBufferRef.current
        ? `${finalTranscriptBufferRef.current} ${cleanedText}`
        : cleanedText;

      clearFinalCommitTimer();
      finalCommitTimerRef.current = window.setTimeout(() => {
        flushFinalTranscript();
      }, FINAL_TRANSCRIPT_COMMIT_DELAY_MS);
    },
    [clearFinalCommitTimer, flushFinalTranscript]
  );

  const createRecognition = useCallback(() => {
    const Recognition = getSpeechRecognitionConstructor();
    if (!Recognition) {
      setError("このブラウザでは音声入力を使えません。");
      return null;
    }

    const recognition = new Recognition();
    recognition.lang = lang;
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onstart = () => {
      setListening(true);
      setError("");
    };

    recognition.onresult = (event) => {
      let finalTranscript = "";
      let interim = "";

      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = result[0]?.transcript ?? "";
        if (result.isFinal) {
          finalTranscript += transcript;
        } else {
          interim += transcript;
        }
      }

      const cleanedFinalTranscript = finalTranscript.trim();
      if (cleanedFinalTranscript) {
        queueFinalTranscript(cleanedFinalTranscript);
      }

      const pendingTranscript = finalTranscriptBufferRef.current.trim();
      const cleanedInterim = interim.trim();
      setInterimTranscript(
        [pendingTranscript, cleanedInterim].filter(Boolean).join(" ")
      );
    };

    recognition.onerror = (event) => {
      if (event.error === "aborted" || event.error === "no-speech") return;

      wantsListeningRef.current = false;
      clearRestartTimer();
      setListening(false);
      setError(event.message || getSpeechErrorMessage(event.error));
    };

    recognition.onend = () => {
      setListening(false);
      if (!wantsListeningRef.current) return;

      clearRestartTimer();
      restartTimerRef.current = window.setTimeout(() => {
        requestStartRef.current();
      }, RESTART_DELAY_MS);
    };

    return recognition;
  }, [clearRestartTimer, lang, queueFinalTranscript, setListening]);

  const start = useCallback(() => {
    wantsListeningRef.current = true;
    setError("");
    resetInterim();
    clearRestartTimer();

    const recognition = recognitionRef.current ?? createRecognition();
    if (!recognition) return;
    recognitionRef.current = recognition;

    if (listeningRef.current) return;

    try {
      setListening(true);
      recognition.start();
    } catch (err) {
      if (err instanceof DOMException && err.name === "InvalidStateError") return;

      wantsListeningRef.current = false;
      setListening(false);
      setError(err instanceof Error ? err.message : "音声入力を開始できませんでした。");
    }
  }, [clearRestartTimer, createRecognition, resetInterim, setListening]);

  const stop = useCallback(() => {
    wantsListeningRef.current = false;
    clearRestartTimer();
    flushFinalTranscript();

    const recognition = recognitionRef.current;
    if (!recognition) {
      setListening(false);
      return;
    }

    try {
      recognition.stop();
    } catch {
      recognition.abort();
    }
    setListening(false);
  }, [clearRestartTimer, flushFinalTranscript, setListening]);

  useEffect(() => {
    requestStartRef.current = start;
  }, [start]);

  useEffect(() => {
    return () => {
      wantsListeningRef.current = false;
      clearRestartTimer();
      clearFinalCommitTimer();
      recognitionRef.current?.abort();
    };
  }, [clearFinalCommitTimer, clearRestartTimer]);

  return {
    supported,
    listening,
    interimTranscript,
    error,
    start,
    stop,
    resetInterim,
    flushFinalTranscript,
  };
}
