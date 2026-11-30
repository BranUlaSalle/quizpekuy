"use client";

import { GoogleOAuthProvider } from "@react-oauth/google";

export default function Providers({ children }) {
  const clientId =
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "quizpekuy-config.apps.googleusercontent.com";

  return (
    <GoogleOAuthProvider clientId={clientId}>
      {children}
    </GoogleOAuthProvider>
  );
}
