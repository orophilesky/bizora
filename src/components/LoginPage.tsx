"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FirebaseError } from "firebase/app";
import {
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
} from "firebase/auth";
import { getFirebaseAuth } from "@/lib/firebase";
import BrandLogo from "./BrandLogo";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);

    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") || "").trim();
    const password = String(form.get("password") || "");

    try {
      await signInWithEmailAndPassword(getFirebaseAuth(), email, password);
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

  async function handleGoogleLogin() {
    setError("");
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
          <h2>Login</h2>
          <p>Enter your details to continue.</p>

          <label htmlFor="email">Email address</label>
          <input
            id="email"
            name="email"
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
            autoComplete="current-password"
            placeholder="Enter your password"
            required
          />

          {error && <p className="login-error" role="alert">{error}</p>}

          <button type="submit" className="login-submit" disabled={loading}>
            {loading ? "Please wait..." : "Login"}
          </button>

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

          <span className="login-note">Use your Firebase email/password or Google account.</span>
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
      return "Enter a valid email address.";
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
