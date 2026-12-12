import { useState, type FormEvent } from "react";

import { getMe, login, register, type User } from "../api";

interface Props {
  onLoggedIn: (user: User) => void;
}

export default function Login({ onLoggedIn }: Props) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === "login") await login(email, password);
      else await register(email, password, fullName);
      onLoggedIn(await getMe());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  const isRegister = mode === "register";

  return (
    <main className="card">
      <h1>AcneDetNet</h1>
      <h2>{isRegister ? "Create a patient account" : "Sign in"}</h2>

      <form onSubmit={onSubmit}>
        {isRegister && (
          <label>
            Full name
            <input value={fullName} onChange={(e) => setFullName(e.target.value)} required />
          </label>
        )}
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={isRegister ? 8 : undefined}
            autoComplete={isRegister ? "new-password" : "current-password"}
          />
        </label>

        {error && <p className="error">{error}</p>}

        <button type="submit" disabled={busy}>
          {busy ? "Please wait…" : isRegister ? "Create account" : "Sign in"}
        </button>
      </form>

      <button
        type="button"
        className="link"
        onClick={() => {
          setMode(isRegister ? "login" : "register");
          setError(null);
        }}
      >
        {isRegister ? "Have an account? Sign in" : "New patient? Create an account"}
      </button>
    </main>
  );
}
