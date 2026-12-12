// Thin client for /api/v1. Tokens live in localStorage; a 401 triggers one refresh + retry.

export type Role = "patient" | "dermatologist" | "admin";

export interface User {
  id: string;
  email: string;
  role: Role;
}

interface Tokens {
  access_token: string;
  refresh_token: string;
}

const BASE = "/api/v1";
const TOKENS_KEY = "acne.tokens";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function getTokens(): Tokens | null {
  const raw = localStorage.getItem(TOKENS_KEY);
  return raw ? (JSON.parse(raw) as Tokens) : null;
}

function saveTokens(tokens: Tokens): void {
  localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens));
}

export function logout(): void {
  localStorage.removeItem(TOKENS_KEY);
}

// FastAPI errors: {"detail": "text"} or {"detail": [{loc, msg}, ...]} for validation
async function errorMessage(res: Response): Promise<string> {
  try {
    const { detail } = await res.json();
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail)) {
      return detail.map((e: { loc?: string[]; msg: string }) => `${e.loc?.at(-1)}: ${e.msg}`).join("; ");
    }
  } catch {
    // not JSON
  }
  return `Request failed (${res.status})`;
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(BASE + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new ApiError(res.status, await errorMessage(res));
  return res.json() as Promise<T>;
}

async function tryRefresh(): Promise<boolean> {
  const refresh_token = getTokens()?.refresh_token;
  if (!refresh_token) return false;
  try {
    saveTokens(await postJson<Tokens>("/auth/refresh", { refresh_token }));
    return true;
  } catch {
    return false;
  }
}

/** Authenticated request. Refreshes the access token once on 401; logs out if that fails. */
export async function authed<T>(path: string, init: RequestInit = {}): Promise<T> {
  const send = () => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${getTokens()?.access_token ?? ""}`);
    return fetch(BASE + path, { ...init, headers });
  };

  let res = await send();
  if (res.status === 401 && (await tryRefresh())) res = await send();
  if (res.status === 401) logout();
  if (!res.ok) throw new ApiError(res.status, await errorMessage(res));
  return res.json() as Promise<T>;
}

export async function login(email: string, password: string): Promise<void> {
  saveTokens(await postJson<Tokens>("/auth/login", { email, password }));
}

export async function register(email: string, password: string, full_name: string): Promise<void> {
  saveTokens(await postJson<Tokens>("/auth/register", { email, password, full_name }));
}

export const getMe = () => authed<User>("/auth/me");
