"use client";

import { FormEvent, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FirebaseError } from "firebase/app";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
} from "firebase/auth";
import { getFirebaseAuth } from "@/lib/firebase";
import BrandLogo from "./BrandLogo";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setStatus("");
    setLoading(true);

    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") || "").trim();
    const password = String(form.get("password") || "");

    try {
      if (mode === "signup") {
        await createUserWithEmailAndPassword(getFirebaseAuth(), email, password);
      } else {
        await signInWithEmailAndPassword(getFirebaseAuth(), email, password);
      }
      router.push("/app");
    } catch (caught) {
      setError(
        caught instanceof FirebaseError
          ? firebaseErrorMessage(caught.code)
          : caught instanceof Error
            ? caught.message
            : "Could not login.",
      );
    } finally {
      setLoading(false);
    }
  }

  function switchMode(nextMode: "login" | "signup") {
    setMode(nextMode);
    setError("");
    setStatus("");
  }

  async function handleGoogleLogin() {
    setError("");
    setStatus("");
    setLoading(true);

    try {
      await signInWithPopup(getFirebaseAuth(), new GoogleAuthProvider());
      router.push("/app");
    } catch (caught) {
      setError(
        caught instanceof FirebaseError
          ? firebaseErrorMessage(caught.code)
          : caught instanceof Error
            ? caught.message
            : "Could not login with Google.",
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotPassword() {
    const email = emailRef.current?.value.trim() || "";
    setError("");
    setStatus("");

    if (!email) {
      setError("Enter your email address first.");
      emailRef.current?.focus();
      return;
    }

    setLoading(true);
    try {
      await sendPasswordResetEmail(getFirebaseAuth(), email);
      setStatus(
        "If an account exists for this email, a password reset link has been sent.",
      );
    } catch (caught) {
      setError(
        caught instanceof FirebaseError
          ? firebaseErrorMessage(caught.code)
          : caught instanceof Error
            ? caught.message
            : "Could not send the password reset email.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="login-page">
      <div className="login-orb login-orb-blue" aria-hidden="true" />
      <div className="login-orb login-orb-yellow" aria-hidden="true" />
      <div className="login-orb login-orb-red" aria-hidden="true" />

      <header className="login-header">
        <Link href="/" className="nav-brand" aria-label="Bizora home">
          <BrandLogo />
        </Link>
        <Link href="/" className="login-back">Back to home</Link>
      </header>

      <section className="login-shell" aria-labelledby="login-title">
        <div className="login-copy">
          <p className="label">Welcome to Bizora</p>
          <h1 id="login-title">Continue your Udyam readiness journey.</h1>
          <p>
            Sign in to access Bizora and keep your business guidance in one place.
          </p>
        </div>

        <form className="login-card" onSubmit={handleSubmit}>
          <div className="auth-mode-switch" aria-label="Choose login or sign up">
            <button
              type="button"
              className={mode === "login" ? "active" : ""}
              onClick={() => switchMode("login")}
              disabled={loading}
            >
              Login
            </button>
            <button
              type="button"
              className={mode === "signup" ? "active" : ""}
              onClick={() => switchMode("signup")}
              disabled={loading}
            >
              Sign up
            </button>
          </div>
          <h2>{mode === "signup" ? "Create account" : "Login"}</h2>
          <p>
            {mode === "signup"
              ? "Naye account ke liye email aur password enter karein."
              : "Enter your details to continue."}
          </p>

          <label htmlFor="email">Email address</label>
          <input
            id="email"
            name="email"
            ref={emailRef}
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            required
          />

          <label htmlFor="password">Password</label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            placeholder="Enter your password"
            required
          />

          {error && <p className="login-error" role="alert">{error}</p>}
          {status && <p className="login-status" role="status">{status}</p>}

          <button type="submit" className="login-submit" disabled={loading}>
            {loading
              ? "Please wait..."
              : mode === "signup"
                ? "Sign up"
                : "Login"}
          </button>

          {mode === "login" && (
            <button
              type="button"
              className="forgot-password"
              onClick={handleForgotPassword}
              disabled={loading}
            >
              Forgot password?
            </button>
          )}

          <div className="login-divider"><span>or</span></div>

          <button
            type="button"
            className="google-login"
            onClick={handleGoogleLogin}
            disabled={loading}
          >
            <span aria-hidden="true" className="google-logo" />
            Continue with Google
          </button>

          <span className="login-note">
            Google ya email/password se login ya account banayein.
          </span>
        </form>
      </section>
    </main>
  );
}

function firebaseErrorMessage(code: string) {
  switch (code) {
    case "auth/invalid-credential":
    case "auth/user-not-found":
    case "auth/wrong-password":
      return "Email or password is incorrect.";
    case "auth/invalid-email":
    case "auth/missing-email":
      return "Enter a valid email address.";
    case "auth/email-already-in-use":
      return "Is email par account already exists. Login karein.";
    case "auth/weak-password":
      return "Password kam se kam 6 characters ka hona chahiye.";
    case "auth/popup-closed-by-user":
      return "Google login popup was closed.";
    case "auth/popup-blocked":
      return "Your browser blocked the Google login popup.";
    case "auth/operation-not-allowed":
      return "This login method is not enabled in Firebase.";
    default:
      return "Login failed. Please try again.";
  }
}
