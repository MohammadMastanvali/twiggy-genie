const API = import.meta.env.VITE_API_URL ?? "";
const AGENT = import.meta.env.VITE_AGENT_URL ?? "/agent";

export async function api<T = any>(path: string, token?: string | null, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${API}/api${path}`, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(data?.message ?? data?.error ?? `Request failed (${res.status})`), { status: res.status });
  return data as T;
}

/** POSTs to the agent and hands each Server-Sent Event to the callback as it arrives. */
export async function stream(path: "/chat" | "/confirm", token: string, body: object, onEvent: (e: any) => void): Promise<void> {
  const res = await fetch(AGENT + path, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => null);
    throw Object.assign(new Error(data?.message ?? `Genie is unavailable (${res.status}).`), { status: res.status });
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop()!;
    for (const p of parts) if (p.startsWith("data: ")) onEvent(JSON.parse(p.slice(6)));
  }
}

export const agentHealth = (): Promise<{ provider: string }> => fetch(`${AGENT}/health`).then((r) => r.json());
