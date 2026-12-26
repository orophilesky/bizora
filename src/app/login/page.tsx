import type { Metadata } from "next";
import LoginPage from "@/components/LoginPage";

export const metadata: Metadata = {
  title: "Bizora",
  description: "Login to continue with Bizora.",
};

export default function Login() {
  return <LoginPage />;
}
