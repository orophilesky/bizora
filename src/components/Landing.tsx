"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Lenis from "lenis";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { onAuthStateChanged } from "firebase/auth";
import { getFirebaseAuth } from "@/lib/firebase";
import BrandLogo from "./BrandLogo";
import HeroScene from "./HeroScene";
import ProductScene from "./ProductScene";

const problems = [
  ["01", "Unclear category", "Investment and turnover can point to different tiers.", "blue"],
  ["02", "Unknown documents", "You should know what is missing before you begin.", "yellow"],
  ["03", "Hard government language", "Facts should be translated into plain Hinglish.", "red"],
  ["04", "Fear of mistakes", "Uncertainty should escalate instead of guess.", "blue"],
];

const steps = [
  ["01", "Speak", "Talk or type in Hinglish."],
  ["02", "Extract", "Capture facts and changes."],
  ["03", "Classify", "Apply deterministic limits."],
  ["04", "Checklist", "Label every requirement."],
  ["05", "Escalate or Draft", "Ask a human or prepare a draft."],
];

export default function Landing() {
  const router = useRouter();
  const [authStatus, setAuthStatus] = useState<
    "checking" | "authenticated" | "logged-out"
  >("checking");

  useEffect(() => {
    return onAuthStateChanged(
      getFirebaseAuth(),
      (user) => {
        setAuthStatus(user ? "authenticated" : "logged-out");
      },
      () => {
        setAuthStatus("logged-out");
      },
    );
  }, []);

  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const lenis = new Lenis({
      duration: 1.05,
      smoothWheel: true,
      wheelMultiplier: 0.92,
      touchMultiplier: 1.1,
    });
    const raf = (time: number) => {
      lenis.raf(time * 1000);
      ScrollTrigger.update();
    };
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);

    const revealTargets = [
      ...document.querySelectorAll<HTMLElement>(".problem-card"),
      ...document.querySelectorAll<HTMLElement>(".timeline-step"),
      ...document.querySelectorAll<HTMLElement>(
        ".section-heading h2, .evidence-copy h2, .safe-card h2",
      ),
      ...document.querySelectorAll<HTMLElement>(".timeline"),
    ];
    document.documentElement.classList.add("reveal-ready");
    revealTargets.forEach((element, index) => {
      element.classList.add("reveal");
      element.style.setProperty("--reveal-delay", `${(index % 5) * 70}ms`);
    });
    const revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-visible");
          revealObserver.unobserve(entry.target);
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -8% 0px" },
    );
    revealTargets.forEach((element) => revealObserver.observe(element));
    gsap.utils.toArray<HTMLElement>(".parallax-blot").forEach((element) => {
      gsap.to(element, {
        yPercent: 18,
        ease: "none",
        scrollTrigger: { trigger: element, start: "top bottom", end: "bottom top", scrub: true },
      });
    });

    return () => {
      lenis.destroy();
      gsap.ticker.remove(raf);
      revealObserver.disconnect();
      document.documentElement.classList.remove("reveal-ready");
      ScrollTrigger.getAll().forEach((trigger) => trigger.kill());
    };
  }, []);

  return (
    <main>
      <header className="site-nav">
        <Link href="/" className="nav-brand" aria-label="Bizora home">
          <BrandLogo />
          <span className="nav-divider" />
          <span className="category-tag">Udyam readiness</span>
        </Link>
        <nav aria-label="Primary navigation">
          <a href="#method">Method</a>
          <a href="#evidence">Evidence</a>
          <a href="#safe">Safe by design</a>
          <Link href="/login" className="nav-cta">Login</Link>
        </nav>
      </header>

      <section className="hero" id="top">
        <HeroScene />
        <div className="dot-grid parallax-blot" aria-hidden="true" />
        <div className="blob blob-blue parallax-blot" aria-hidden="true" />
        <div className="blob blob-red parallax-blot" aria-hidden="true" />
        <div className="hero-inner">
          <p className="hero-kicker label">Guidance before registration</p>
          <h1 className="hero-title">
            <span className="hero-line"><span>Prepare for</span></span>
            <span className="hero-line"><span className="gradient-word">Udyam</span></span>
            <span className="hero-line"><span>with confidence.</span></span>
          </h1>
          <p className="hero-copy">
            Speak or type in Hinglish. Bizora extracts facts, applies deterministic rules,
            and shows what still needs confirmation.
          </p>
          <div className="hero-actions">
            <button
              type="button"
              className="primary-button"
              disabled={authStatus === "checking"}
              aria-busy={authStatus === "checking"}
              onClick={() =>
                router.push(
                  authStatus === "authenticated" ? "/app" : "/login",
                )
              }
            >
              {authStatus === "checking" ? "Checking…" : "Try Bizora"}
            </button>
            <a href="#method" className="text-button">See the method</a>
          </div>
        </div>
        <div className="hero-product">
          <ProductScene />
        </div>
      </section>

      <section className="section problem-section">
        <div className="section-heading">
          <p className="label">The problem</p>
          <h2>Registration starts with uncertainty.</h2>
          <p>Bizora turns that uncertainty into visible checks, sources, and a clear escalation path.</p>
        </div>
        <div className="problem-grid">
          {problems.map(([number, title, copy, tone]) => (
            <article className={`problem-card tone-${tone}`} key={title}>
              <div className="squircle"><span>{number}</span></div>
              <h3>{title}</h3>
              <p>{copy}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="section method-section" id="method">
        <div className="section-heading">
          <p className="label">Methodology</p>
          <h2>Five steps. One deterministic core.</h2>
        </div>
        <div className="timeline">
          <div className="timeline-line"><span className="timeline-line-fill" /></div>
          {steps.map(([number, title, copy]) => (
            <article className="timeline-step" key={title}>
              <div className="timeline-circle">{number}</div>
              <h3>{title}</h3>
              <p>{copy}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="section evidence-section" id="evidence">
        <div className="evidence-copy">
          <p className="label">Evidence band</p>
          <h2>48 internal text cases. Not a speech benchmark.</h2>
          <p>
            The deterministic engine is tested against a fixed text-based set. It is not a
            claim about microphone accuracy or government approval.
          </p>
        </div>
        <div className="evidence-stats">
          <div><strong>100%</strong><span>Engine category accuracy</span></div>
          <div><strong>72%</strong><span>Turnover-only baseline</span></div>
          <div><strong>0%</strong><span>Baseline escalation / missing-doc detection</span></div>
        </div>
      </section>

      <section className="section safe-section" id="safe">
        <div className="safe-card">
          <div className="safe-icon" aria-hidden="true">
            <span className="safe-icon-dot safe-icon-dot-blue" />
            <span className="safe-icon-dot safe-icon-dot-yellow" />
            <span className="safe-icon-dot safe-icon-dot-red" />
            <svg viewBox="0 0 32 32" focusable="false">
              <path d="M16 3 27 7v8c0 7.2-4.5 11.9-11 14-6.5-2.1-11-6.8-11-14V7l11-4Z" />
              <path d="m10.5 16.2 3.6 3.6 7.5-8" />
            </svg>
          </div>
          <p className="label">Safe by design</p>
          <h2>Never confuse guidance with an official decision.</h2>
          <p>
            Bizora does not submit, approve, certify, or register anything. Text and voice
            are sent to Groq for processing, login data is stored by Firebase, and Bizora
            does not intentionally store chat or facts in its own database.
          </p>
          <div className="safe-pills">
            <span>Text & voice sent to Groq</span>
            <span>Login data stored by Firebase</span>
            <span>Visible rule source</span>
            <span>Human escalation</span>
          </div>
        </div>
      </section>

      <footer className="site-footer">
        <div className="footer-brand">
          <BrandLogo />
          <span className="category-tag">Udyam readiness</span>
        </div>
        <p>© 2026 BIZORA · GUIDANCE ONLY · NOT AN OFFICIAL PORTAL</p>
        <div className="socials" aria-label="Social links">
          <a href="#top" aria-label="LinkedIn">in</a>
          <a href="#top" aria-label="X">x</a>
          <a href="#top" aria-label="Instagram">ig</a>
        </div>
      </footer>
    </main>
  );
}
