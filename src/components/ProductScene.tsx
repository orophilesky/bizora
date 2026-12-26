"use client";

import { useEffect, useState } from "react";
import BrandLogo from "./BrandLogo";

const stages = [
  "Owner speaks",
  "Facts extracted",
  "Micro classified",
  "Turnover changed",
  "Checklist updated",
];

export default function ProductScene() {
  const [stage, setStage] = useState(0);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      const frame = requestAnimationFrame(() => setStage(4));
      return () => cancelAnimationFrame(frame);
    }

    const section = document.getElementById("product-pin");
    if (!section) return;

    let timers: number[] = [];
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        timers = [1, 2, 3, 4].map((nextStage, index) =>
          window.setTimeout(() => setStage(nextStage), (index + 1) * 900),
        );
      },
      { threshold: 0.35 },
    );
    observer.observe(section);

    return () => {
      observer.disconnect();
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);

  return (
    <section id="product-pin" className="product-pin" aria-label="Interactive product walkthrough">
      <div className="product-pin-inner">
        <div className="scene-label">
          <span>Scripted walkthrough</span>
          <strong>{stages[stage]}</strong>
        </div>
        <div className="product-window">
          <div className="product-mockup">
            <div className="mock-nav">
              <BrandLogo />
              <span className="category-tag">Guidance demo</span>
            </div>
            <div className="mock-grid">
              <div className="mock-chat">
                <div className="mock-bubble ai">Aapka business kya karta hai?</div>
                <div className="mock-bubble user">Retail shop, proprietor. Investment 1 crore, turnover 6 crore.</div>
                {stage >= 1 && <div className="mock-bubble ai">Facts extracted. PAN and Aadhaar confirmation still needed.</div>}
                {stage >= 3 && <div className="mock-bubble user">Turnover actually 12 crore.</div>}
                {stage >= 4 && <div className="mock-bubble ai">Category updated to Small. Checklist changed.</div>}
              </div>
              <div className="mock-pack">
                <div className="mock-kicker">Readiness pack</div>
                <div className={`mock-category ${stage >= 3 ? "small" : ""}`}>
                  <span>Category</span>
                  <strong>{stage >= 3 ? "Small" : "Micro"}</strong>
                </div>
                <div className="mock-status">
                  <div><span>Applicable</span><i style={{ width: "76%" }} /></div>
                  <div><span>Conditional</span><i style={{ width: stage >= 3 ? "54%" : "38%" }} /></div>
                  <div><span>Unresolved</span><i style={{ width: stage >= 3 ? "44%" : "70%" }} /></div>
                </div>
                <div className="mock-docs">
                  <b>Document checklist</b>
                  <span className={stage >= 4 ? "changed" : ""}>PAN — {stage >= 4 ? "Confirm" : "Missing"}</span>
                  <span>Aadhaar — Confirm</span>
                  <span>GSTIN — {stage >= 3 ? "Confirm threshold" : "Not needed"}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
