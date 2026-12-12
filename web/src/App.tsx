import { useEffect, useState } from "react";

import { getMe, getTokens, logout, type User } from "./api";
import Home from "./pages/Home";
import Login from "./pages/Login";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(() => getTokens() !== null);

  // Restore the session from stored tokens on first load
  useEffect(() => {
    if (!getTokens()) return;
    getMe()
      .then(setUser)
      .catch(() => logout())
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <p className="center">Loading…</p>;
  if (!user) return <Login onLoggedIn={setUser} />;
  return (
    <Home
      user={user}
      onLogout={() => {
        logout();
        setUser(null);
      }}
    />
  );
}
