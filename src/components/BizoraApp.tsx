"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import type { Facts, Pack } from "@/lib/types";
import { getFirebaseAuth } from "@/lib/firebase";
import BrandLogo from "./BrandLogo";

type ChatMessage = { role: "ai" | "user"; text: string };

type SpeechRecognitionInstance = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};

type SpeechRecognitionResultEvent = {
  results: ArrayLike<{ 0: { transcript: string } }>;
};

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

const initialFacts: Facts = {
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
  { label: "Micro case", facts: initialFacts },
  {
    label: "Turnover change to Small",
    facts: { ...initialFacts, turnover_cr: 12 },
  },
  {
    label: "Missing PAN",
    facts: { ...initialFacts, pan: null, pan_verified: false },
  },
  {
    label: "GST conflict escalation",
    facts: { ...initialFacts, turnover_cr: 50, gstin: null, gst_verified: false },
  },
  {
    label: "Out of MSME limits",
    facts: { ...initialFacts, investment_cr: 130, turnover_cr: 550 },
  },
  {
    label: "Unclear investment basis",
    facts: { ...initialFacts, investment_cr: undefined },
  },
  {
    label: "Already registered",
    facts: { ...initialFacts, already_registered: true },
  },
];

const apiBase = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "");

const greetingPattern = /^(?:hello|hi|hey|namaste|namaskar)(?:\s+(?:there|ji|bhai|didi))?$/i;

const formatAmount = (value: number, unit: "lakh" | "crore" | undefined) => {
  const displayValue = unit === "lakh" ? value * 100 : value;
  return `${Number(displayValue.toFixed(6))} ${unit || "crore"}`;
};

async function getApiHeaders() {
  const user = getFirebaseAuth().currentUser;
  if (!user) throw new Error("Please login to continue.");
  const token = await user.getIdToken();
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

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
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState("");
  const packRef = useRef<Pack | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const unsubscribe = onAuthStateChanged(getFirebaseAuth(), (user) => {
        if (!user) {
          router.replace("/login");
          return;
        }
        setAuthReady(true);
      });
      return unsubscribe;
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Firebase auth failed.";
      queueMicrotask(() => setAuthError(message));
    }
  }, [router]);

  const evaluateFacts = useCallback(async (nextFacts: Facts) => {
    setLoading(true);
    setError("");
    setPreviousCategory(packRef.current?.category || null);
    try {
      if (!apiBase) throw new Error("NEXT_PUBLIC_API_URL is not configured.");
      const headers = await getApiHeaders();
      const response = await fetch(`${apiBase}/api/evaluate`, {
        method: "POST",
        headers,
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
    if (!authReady) return;
    const timer = window.setTimeout(() => evaluateFacts(initialFacts), 0);
    return () => window.clearTimeout(timer);
  }, [authReady, evaluateFacts]);

  const parseAndEvaluate = async (text: string) => {
    if (!text.trim()) return;
    setMessages((current) => [...current, { role: "user", text }]);
    setInput("");
    const normalizedText = text.trim().replace(/[!.,?]+$/, "");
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
      const headers = await getApiHeaders();
      const response = await fetch(`${apiBase}/api/parse`, {
        method: "POST",
        headers,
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
          const chatHeaders = await getApiHeaders();
          const chatResponse = await fetch(`${apiBase}/api/chat`, {
            method: "POST",
            headers: chatHeaders,
            body: JSON.stringify({
              text,
              current_facts: result.facts,
              provided_facts: nextProvidedFacts,
            }),
          });
          if (!chatResponse.ok) throw new Error(`Chat API returned ${chatResponse.status}`);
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
    setMessages((current) => [
      ...current,
      { role: "user", text: `Scenario: ${scenario.label}` },
      { role: "ai", text: `Loaded ${scenario.label}. The pack is re-evaluating.` },
    ]);
    evaluateFacts(scenario.facts);
  };

  const startMic = () => {
    const speechWindow = window as unknown as {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const Recognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setError("Speech recognition is not supported in this browser. Use the text fallback.");
      return;
    }
    const recognition = new Recognition();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = "hi-IN";
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript || "";
      setInput(transcript);
    };
    recognition.onerror = (event) => {
      setError(`Mic error: ${event.error}. Use the text fallback.`);
      setListening(false);
    };
    recognition.onend = () => setListening(false);
    setListening(true);
    try {
      recognition.start();
    } catch (caught) {
      setListening(false);
      setError(caught instanceof Error ? caught.message : "Could not start the microphone.");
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

  const statusWidth = (status: string) => {
    if (status === "Applicable") return "82%";
    if (status === "Conditional") return "54%";
    if (status === "Unresolved") return "68%";
    return "24%";
  };

  if (authError) {
    return (
      <main className="app-loading">
        <p role="alert">{authError}</p>
      </main>
    );
  }

  if (!authReady) {
    return <main className="app-loading"><p>Checking login...</p></main>;
  }

  return (
    <main className="app-shell">
      <header className="app-nav">
        <Link href="/" className="nav-brand">
          <BrandLogo />
          <span className="category-tag">Working demo</span>
        </Link>
        <button type="button" className="print-button" onClick={() => window.print()}>
          Print / PDF
        </button>
      </header>

      <div className="app-privacy">
        Please do not enter Aadhaar, PAN or password in the app. Session only. Facts are not stored.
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
                {message.role === "ai" && <div className="ai-avatar">AI</div>}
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
            <label htmlFor="chat-input">Type or talk in Hinglish</label>
            <div className="chat-mode-switch" role="group" aria-label="Chat input mode">
              <button
                type="button"
                className="type-button"
                onClick={() => inputRef.current?.focus()}
              >
                Message
              </button>
              <button
                type="button"
                className={`voice-button ${listening ? "listening" : ""}`}
                onClick={startMic}
                aria-pressed={listening}
                aria-label={listening ? "Listening in Hindi" : "Start Hindi microphone"}
                title={listening ? "Listening..." : "Talk in Hindi"}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  width="22"
                  height="22"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                  <path d="M12 19v3" />
                  <path d="M8 22h8" />
                </svg>
              </button>
            </div>
            <div>
              <input
                id="chat-input"
                ref={inputRef}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="Example: turnover 12 crore"
              />
              <button type="submit" disabled={loading}>Send</button>
            </div>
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
