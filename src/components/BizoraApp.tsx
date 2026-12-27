"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { onAuthStateChanged, signOut } from "firebase/auth";
import {
  getRecordingExtension,
  selectSupportedRecordingMimeType,
} from "@/lib/audioRecorder";
import type { Facts, Pack } from "@/lib/types";
import { getFirebaseAuth } from "@/lib/firebase";
import BrandLogo from "./BrandLogo";

type ChatMessage = { role: "ai" | "user"; text: string };
type VoiceState = "idle" | "recording" | "processing";

const initialFacts: Facts = {};

const demoFacts: Facts = {
  activity: "Retail",
  organisation_type: "Proprietorship",
  investment_cr: 1.2,
  investment_unit: "crore",
  turnover_cr: 6,
  turnover_unit: "crore",
  pan: "provided",
  aadhaar: "provided",
  gstin: null,
  gst_verified: false,
  pan_verified: false,
  aadhaar_verified: false,
};

const scenarios: Array<{ label: string; facts: Facts }> = [
  { label: "Micro case", facts: demoFacts },
  {
    label: "Turnover change to Small",
    facts: { ...demoFacts, turnover_cr: 12 },
  },
  {
    label: "Missing PAN",
    facts: { ...demoFacts, pan: null, pan_verified: false },
  },
  {
    label: "GST conflict escalation",
    facts: { ...demoFacts, turnover_cr: 50, gstin: null, gst_verified: false },
  },
  {
    label: "Out of MSME limits",
    facts: { ...demoFacts, investment_cr: 130, turnover_cr: 550 },
  },
  {
    label: "Unclear investment basis",
    facts: { ...demoFacts, investment_cr: undefined },
  },
  {
    label: "Already registered",
    facts: { ...demoFacts, already_registered: true },
  },
];

const apiBase = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "");

const greetingPattern = /^(?:hello|hi|hey|namaste|namaskar)(?:\s+(?:there|ji|bhai|didi))?$/i;
const newBusinessPattern = /^(?:new|naya)\s+(?:business|kaam)(?:\s+(?:start|shuru|chalu))?$/i;

const formatAmount = (value: number, unit: "lakh" | "crore" | undefined) => {
  const displayValue = unit === "lakh" ? value * 100 : value;
  return `${Number(displayValue.toFixed(6))} ${unit || "crore"}`;
};

const getAuthHeaders = async () => {
  const user = getFirebaseAuth().currentUser;
  if (!user) throw new Error("Login required.");
  const token = await user.getIdToken();
  return { Authorization: `Bearer ${token}` };
};

export default function BizoraApp() {
  const router = useRouter();
  const [facts, setFacts] = useState<Facts>(initialFacts);
  const [providedFacts, setProvidedFacts] = useState<Facts>({});
  const [pack, setPack] = useState<Pack | null>(null);
  const [previousCategory, setPreviousCategory] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: "ai", text: "Namaste. Tell me your business activity, organisation type, investment and turnover." },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [voiceState, setVoiceState] = useState<VoiceState>("idle");
  const [error, setError] = useState("");
  const [authChecking, setAuthChecking] = useState(true);
  const packRef = useRef<Pack | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(
      getFirebaseAuth(),
      (user) => {
        if (!user) {
          router.replace("/login");
          return;
        }
        setAuthChecking(false);
      },
      () => {
        setError("Could not verify your login.");
        setAuthChecking(false);
      },
    );
    return unsubscribe;
  }, [router]);

  const evaluateFacts = useCallback(async (nextFacts: Facts) => {
    setLoading(true);
    setError("");
    setPreviousCategory(packRef.current?.category || null);
    try {
      if (!apiBase) throw new Error("NEXT_PUBLIC_API_URL is not configured.");
      const authHeaders = await getAuthHeaders();
      const response = await fetch(`${apiBase}/api/evaluate`, {
        method: "POST",
        headers: {
          ...authHeaders,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ facts: nextFacts }),
      });
      if (!response.ok) throw new Error(`Evaluate API returned ${response.status}`);
      const result = (await response.json()) as Pack;
      setPack(result);
      packRef.current = result;
      setFacts(nextFacts);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not evaluate facts.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => evaluateFacts(initialFacts), 0);
    return () => window.clearTimeout(timer);
  }, [evaluateFacts]);

  useEffect(() => {
    return () => {
      if (recordingTimerRef.current !== null) {
        window.clearTimeout(recordingTimerRef.current);
      }
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.ondataavailable = null;
        recorder.onerror = null;
        recorder.onstop = null;
        recorder.stop();
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const parseAndEvaluate = async (text: string) => {
    if (!text.trim()) return;
    setMessages((current) => [...current, { role: "user", text }]);
    setInput("");
    const normalizedText = text.trim().replace(/[!.,?]+$/, "");
    if (newBusinessPattern.test(normalizedText)) {
      setFacts({});
      setProvidedFacts({});
      setPack(null);
      packRef.current = null;
      setPreviousCategory(null);
      setError("");
      setMessages((current) => [
        ...current,
        {
          role: "ai",
          text: "Naya business shuru kar rahe hain. Business manufacturing hai ya trading?",
        },
      ]);
      await evaluateFacts({});
      return;
    }
    if (greetingPattern.test(normalizedText)) {
      setError("");
      setMessages((current) => [
        ...current,
        {
          role: "ai",
          text: "Welcome to Bizora! Tell me your business activity, organisation type, investment and turnover.",
        },
      ]);
      return;
    }
    setLoading(true);
    setError("");
    try {
      if (!apiBase) throw new Error("NEXT_PUBLIC_API_URL is not configured.");
      const authHeaders = await getAuthHeaders();
      const response = await fetch(`${apiBase}/api/parse`, {
        method: "POST",
        headers: {
          ...authHeaders,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text, current_facts: facts }),
      });
      if (!response.ok) throw new Error(`Parse API returned ${response.status}`);
      const result = (await response.json()) as {
        facts: Facts;
        changes: Record<string, unknown>;
        missing_units?: string[];
      };
      const changeKeys = Object.keys(result.changes);
      const nextProvidedFacts = {
        ...providedFacts,
        ...result.changes,
      } as Facts;
      setProvidedFacts(nextProvidedFacts);
      setFacts(result.facts);
      let reply = changeKeys.length
        ? `Facts updated: ${changeKeys.join(", ")}. Re-evaluating the readiness pack.`
        : "I did not find a new fact. Please include the amount or confirm the missing item.";

      await evaluateFacts(result.facts);

      if (result.missing_units?.length) {
        const fields = result.missing_units.join(" and ");
        reply = `Please specify the unit for ${fields}: lakh, lac, crore or cr.`;
      } else {
        try {
          const authHeaders = await getAuthHeaders();
          const chatResponse = await fetch(`${apiBase}/api/chat`, {
            method: "POST",
            headers: {
              ...authHeaders,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              text,
              current_facts: result.facts,
              provided_facts: nextProvidedFacts,
            }),
          });
          if (!chatResponse.ok) {
            const chatError = (await chatResponse.json()) as { detail?: string };
            throw new Error(
              chatError.detail || `Chat API returned ${chatResponse.status}`,
            );
          }
          const chatResult = (await chatResponse.json()) as { reply: string };
          reply = chatResult.reply;
        } catch (chatCaught) {
          setError(
            chatCaught instanceof Error
              ? `${chatCaught.message}. Showing the deterministic reply instead.`
              : "Chat API unavailable. Showing the deterministic reply instead.",
          );
        }
      }

      setMessages((current) => [
        ...current,
        {
          role: "ai",
          text: reply,
        },
      ]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not parse the message.");
      setLoading(false);
    }
  };

  const applyScenario = (scenario: (typeof scenarios)[number]) => {
    setFacts({});
    setProvidedFacts({});
    setPack(null);
    packRef.current = null;
    setPreviousCategory(null);
    setMessages((current) => [
      ...current,
      { role: "user", text: `Scenario: ${scenario.label}` },
      { role: "ai", text: `Loaded ${scenario.label}. The pack is re-evaluating.` },
    ]);
    evaluateFacts(scenario.facts);
  };

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  const stopRecording = () => {
    if (recordingTimerRef.current !== null) {
      window.clearTimeout(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === "inactive") {
      stopStream();
      setVoiceState("idle");
      return;
    }
    setVoiceState("processing");
    recorder.stop();
  };

  const transcribeRecording = async (blob: Blob) => {
    setVoiceState("processing");
    setError("");
    try {
      if (!apiBase) throw new Error("NEXT_PUBLIC_API_URL is not configured.");
      const formData = new FormData();
      const authHeaders = await getAuthHeaders();
      const extension = getRecordingExtension(blob.type);
      if (!extension) {
        throw new Error("Unsupported recording format.");
      }
      formData.append("file", blob, `recording.${extension}`);

      const response = await fetch(`${apiBase}/api/transcribe`, {
        method: "POST",
        headers: authHeaders,
        body: formData,
      });
      if (!response.ok) {
        const result = (await response.json()) as { detail?: string };
        throw new Error(result.detail || `Transcription API returned ${response.status}`);
      }
      const result = (await response.json()) as { transcript: string };
      const transcript = result.transcript.trim();
      if (!transcript) throw new Error("Transcription returned an empty result.");
      setInput((current) =>
        [current.trim(), transcript].filter(Boolean).join(" "),
      );
      inputRef.current?.focus();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not transcribe the recording.",
      );
    } finally {
      setVoiceState("idle");
      mediaRecorderRef.current = null;
      chunksRef.current = [];
      stopStream();
    }
  };

  const startMic = async () => {
    if (voiceState === "processing") return;
    if (voiceState === "recording") {
      stopRecording();
      return;
    }

    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Audio recording is not supported in this browser. Use the text fallback.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;
      const mimeType = selectSupportedRecordingMimeType((type) =>
        MediaRecorder.isTypeSupported(type),
      );
      if (!mimeType) {
        setError("No supported audio recording format was found.");
        stopStream();
        return;
      }
      const recorder = new MediaRecorder(
        stream,
        { mimeType, audioBitsPerSecond: 128000 },
      );
      chunksRef.current = [];
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        setError("Recording failed. Please try again.");
        setVoiceState("idle");
        stopStream();
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType,
        });
        void transcribeRecording(blob);
      };
      recorder.start(250);
      setVoiceState("recording");
      recordingTimerRef.current = window.setTimeout(stopRecording, 60_000);
    } catch (caught) {
      stopStream();
      setVoiceState("idle");
      const errorName = caught instanceof DOMException ? caught.name : "";
      const messages: Record<string, string> = {
        NotAllowedError: "Microphone permission denied. Allow microphone access and try again.",
        PermissionDeniedError: "Microphone permission denied. Allow microphone access and try again.",
        NotFoundError: "Microphone not found. Check your microphone and try again.",
        NotReadableError: "Microphone is busy or unavailable. Close other apps and try again.",
      };
      setError(
        messages[errorName] ||
          (caught instanceof Error ? caught.message : "Could not start recording."),
      );
    }
  };

  const factsSummary = useMemo(
    () => [
      ["Activity", facts.activity || "Unresolved"],
      ["Organisation", facts.organisation_type || "Unresolved"],
      [
        "Investment",
        facts.investment_cr === undefined
          ? "Unresolved"
          : formatAmount(facts.investment_cr, facts.investment_unit),
      ],
      [
        "Turnover",
        facts.turnover_cr === undefined
          ? "Unresolved"
          : formatAmount(facts.turnover_cr, facts.turnover_unit),
      ],
    ],
    [facts],
  );

  const handleLogout = async () => {
    setError("");
    try {
      await signOut(getFirebaseAuth());
      router.replace("/login");
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not log out.",
      );
    }
  };

  const statusWidth = (status: string) => {
    if (status === "Applicable") return "82%";
    if (status === "Conditional") return "54%";
    if (status === "Unresolved") return "68%";
    if (status === "Missing") return "68%";
    return "24%";
  };

  if (authChecking) {
    return (
      <main className="app-loading">
        <div className="auth-loading" role="status" aria-live="polite">
          <BrandLogo />
          <span className="auth-loading-spinner" aria-hidden="true" />
          <small>Checking your login…</small>
        </div>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="app-nav">
        <Link href="/" className="nav-brand">
          <BrandLogo />
          <span className="category-tag">Working demo</span>
        </Link>
        <div className="app-nav-actions">
          <button type="button" className="print-button" onClick={() => window.print()}>
            Print / PDF
          </button>
          <button type="button" className="logout-button" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </header>

      <div className="app-privacy">
        Please do not enter Aadhaar, PAN or password. Text and voice are sent to
        Groq for processing. Login data is stored by Firebase. Bizora does not
        intentionally store chat or facts in its own database.
      </div>
      {error && <div className="app-error" role="alert">{error}</div>}

      <section className="scenario-strip" aria-label="Scenario chips">
        {scenarios.map((scenario) => (
          <button type="button" key={scenario.label} onClick={() => applyScenario(scenario)}>
            {scenario.label}
          </button>
        ))}
      </section>

      <div className="app-grid">
        <section className="chat-panel" aria-labelledby="chat-heading">
          <div className="panel-heading">
            <div>
              <p className="label">Hinglish chat</p>
              <h1 id="chat-heading">Speak or type</h1>
            </div>
          </div>
          <div className="chat-list" aria-live="polite" aria-relevant="additions">
            {messages.map((message, index) => (
              <div className={`chat-row ${message.role}`} key={`${message.role}-${index}`}>
                {message.role === "ai" && (
                  <div className="ai-avatar" role="img" aria-label="Bizora">
                    <Image
                      src="/bizora-mark.png"
                      alt=""
                      width={40}
                      height={40}
                      unoptimized
                    />
                  </div>
                )}
                <div className="chat-bubble">{message.text}</div>
              </div>
            ))}
          </div>
          <form
            className="chat-form"
            onSubmit={(event) => {
              event.preventDefault();
              parseAndEvaluate(input);
            }}
          >
            <label htmlFor="chat-input" className="chat-label">Type or talk in Hinglish</label>
            <div className="chat-input-shell">
              <input
                id="chat-input"
                ref={inputRef}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="Type or speak..."
              />
              {input.trim() ? (
                <button
                  type="submit"
                  className="send-button"
                  disabled={loading}
                  aria-label="Send message"
                  title="Send message"
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" width="26" height="26">
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </button>
              ) : (
                <button
                  type="button"
                  className={`voice-button ${voiceState === "recording" ? "listening" : ""}`}
                  onClick={startMic}
                  disabled={voiceState === "processing"}
                  aria-pressed={voiceState === "recording"}
                  aria-label={
                    voiceState === "recording"
                      ? "Stop recording"
                      : voiceState === "processing"
                        ? "Processing recording"
                        : "Start Hindi microphone"
                  }
                  title={
                    voiceState === "recording"
                      ? "Stop recording"
                      : voiceState === "processing"
                        ? "Processing recording"
                        : "Talk in Hindi"
                  }
                >
                  <svg
                    aria-hidden="true"
                    viewBox="4 1 16 23"
                    width="24"
                    height="24"
                    fill="currentColor"
                  >
                    <path d="M12 14.5a3.5 3.5 0 0 0 3.5-3.5V5a3.5 3.5 0 1 0-7 0v6a3.5 3.5 0 0 0 3.5 3.5Z" />
                    <path d="M19 10.5a1 1 0 1 0-2 0A5 5 0 0 1 7 10.5a1 1 0 1 0-2 0 7 7 0 0 0 6 6.93V21H8.5a1 1 0 1 0 0 2h7a1 1 0 1 0 0-2H13v-3.57a7 7 0 0 0 6-6.93Z" />
                  </svg>
                </button>
              )}
            </div>
            <p
              className={`voice-status ${voiceState === "idle" ? "voice-status-empty" : ""}`}
              aria-live="polite"
            >
              {voiceState === "recording"
                ? "Recording… tap the mic to stop (max 60 seconds)."
                : voiceState === "processing"
                  ? "Processing your audio…"
                  : "Tap the mic to record in Hindi or Hinglish."}
            </p>
          </form>
        </section>

        <section className="pack-panel" aria-labelledby="pack-heading">
          <div className="panel-heading">
            <div>
              <p className="label">Live readiness pack</p>
              <h2 id="pack-heading">Category & requirements</h2>
            </div>
            {pack && <span className="rule-source">{pack.rule_source}</span>}
          </div>

          {pack ? (
            <>
              <div className="category-card">
                <span>Category</span>
                <strong>{pack.category}</strong>
                <small>{pack.category_basis}</small>
              </div>

              {previousCategory && previousCategory !== pack.category && (
                <div className="category-diff">
                  <span>Before</span><b>{previousCategory}</b>
                  <span>→</span>
                  <span>After</span><b>{pack.category}</b>
                </div>
              )}

              <div className="facts-grid">
                {factsSummary.map(([label, value]) => (
                  <div key={label}><span>{label}</span><b>{value}</b></div>
                ))}
              </div>

              <div className="requirements">
                {pack.requirements.map((requirement) => (
                  <article className={`requirement status-${requirement.status.toLowerCase().replaceAll(" ", "-")}`} key={requirement.key}>
                    <div className="requirement-top">
                      <strong>{requirement.label}</strong>
                      <span>{requirement.status}</span>
                    </div>
                    <div className="progress"><i style={{ width: statusWidth(requirement.status) }} /></div>
                    <p>{requirement.reason}</p>
                    <div className="source-row">
                      <span>Source: {requirement.source}</span>
                      {!requirement.verified && <b>Source to confirm</b>}
                    </div>
                  </article>
                ))}
              </div>

              <div className="pack-two-col">
                <div className="checklist">
                  <h3>Document checklist</h3>
                  {pack.documents.map((document) => (
                    <div key={document.key}>
                      <span>{document.label}</span>
                      <b className={document.status}>{document.status}</b>
                      <small>Source: {document.source}</small>
                    </div>
                  ))}
                </div>
                <div className="escalation">
                  <h3>Escalation notes</h3>
                  {pack.escalation.length ? pack.escalation.map((item) => (
                    <div className="escalation-item" key={item.note}>
                      <p>{item.note}</p>
                      <small>Source: {item.source}</small>
                    </div>
                  )) : <p>No escalation needed.</p>}
                </div>
              </div>

              <div className="submission">
                <h3>{pack.mock_submission.status}</h3>
                <p>{pack.mock_submission.notice}</p>
                <small>Source: {pack.mock_submission.source}</small>
              </div>

              <details className="audit">
                <summary>Audit trail</summary>
                {pack.audit.map((event, index) => (
                  <div key={`${event.event}-${index}`}>
                    <b>{event.event}</b>
                    <span>{event.rule}</span>
                    <small>{event.source}</small>
                  </div>
                ))}
              </details>
            </>
          ) : (
            <div className="pack-loading">{loading ? "Evaluating…" : "Waiting for facts."}</div>
          )}
        </section>
      </div>

    </main>
  );
}
