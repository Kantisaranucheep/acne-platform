import type { Role, User } from "../api";

interface Props {
  user: User;
  onLogout: () => void;
}

// One app, UI chosen by role. Placeholders until scans and patients exist.
const PLACEHOLDER: Record<Role, string> = {
  patient: "Your scans will appear here.",
  dermatologist: "Your clinic's patients will appear here.",
  admin: "Model and system settings will appear here.",
};

export default function Home({ user, onLogout }: Props) {
  return (
    <main className="card">
      <header className="row">
        <h1>AcneDetNet</h1>
        <button type="button" className="link" onClick={onLogout}>
          Sign out
        </button>
      </header>
      <p>
        Signed in as <strong>{user.email}</strong> <span className="badge">{user.role}</span>
      </p>
      <p className="muted">{PLACEHOLDER[user.role]}</p>
    </main>
  );
}
