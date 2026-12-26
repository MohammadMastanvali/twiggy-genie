import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, stream, agentHealth } from "./api";
import { Browse } from "./Browse";

const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];
const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const label = (s: string) => s.replaceAll("_", " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());

type Tool = { id: string; name: string; args: unknown; by: string; summary?: string; ok?: boolean; ms?: number };
type Entry = { who: "you" | "genie"; text: string; tools: Tool[] };

export function App() {
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem("twiggy.token"));
  const signIn = (t: string | null) => { t ? sessionStorage.setItem("twiggy.token", t) : sessionStorage.removeItem("twiggy.token"); setToken(t); };
  return token ? <Workspace token={token} signOut={signIn} /> : <Welcome onToken={signIn} />;
}

function Welcome({ onToken }: { onToken: (t: string) => void }) {
  const [mode, setMode] = useState<"guest" | "login" | "register">("guest");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const profile = { diet: f.get("diet"), city: f.get("city"), allergens: f.getAll("allergens") };
    const budget = Number(f.get("budget")) || undefined;
    setBusy(true); setError("");
    try {
      const r = mode === "guest" ? await api("/eval/token", null, { body: { ...profile, budget } })
        : mode === "login" ? await api("/auth/login", null, { body: { email: f.get("email"), password: f.get("password") } })
        : await api("/auth/register", null, { body: { ...profile, fullName: f.get("fullName"), email: f.get("email"), password: f.get("password"), defaultBudget: budget } });
      onToken(r.token);
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  return (
    <main className="welcome">
      <h1>Twiggy Genie</h1>
      <p>Say what you feel like eating. Genie builds the order, and nothing is placed until you approve it.</p>
      <div className="tabs" role="tablist">
        {(["guest", "login", "register"] as const).map((m) => (
          <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)}>{m === "guest" ? "Try as guest" : m === "login" ? "Sign in" : "Create account"}</button>
        ))}
      </div>
      <form onSubmit={submit}>
        {mode === "register" && <label>Name<input name="fullName" required /></label>}
        {mode !== "guest" && <>
          <label>Email<input name="email" type="email" required autoComplete="email" /></label>
          <label>Password<input name="password" type="password" required minLength={mode === "register" ? 8 : 1} /></label>
        </>}
        {mode !== "login" && <>
          <label>City<select name="city">{CITIES.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Diet<select name="diet"><option value="veg">Vegetarian</option><option value="jain">Jain</option><option value="eggetarian">Eggetarian</option><option value="nonveg">Non-vegetarian</option></select></label>
          <fieldset><legend>Allergies</legend>{ALLERGENS.map((a) => <label key={a} className="check"><input type="checkbox" name="allergens" value={a} />{label(a)}</label>)}</fieldset>
          <label>Budget per order (₹, optional)<input name="budget" type="number" min="1" /></label>
        </>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{mode === "guest" ? "Start ordering" : mode === "login" ? "Sign in" : "Create account"}</button>
      </form>
    </main>
  );
}

function Workspace({ token, signOut }: { token: string; signOut: (t: null) => void }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<any>(null);
  const [cart, setCart] = useState<any>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [error, setError] = useState("");
  const [view, setView] = useState<"chat" | "browse" | "cart" | "orders">("chat");
  const sessionId = useRef(crypto.randomUUID());
  const end = useRef<HTMLDivElement>(null);

  const fail = useCallback((e: unknown) => {
    if ((e as { status?: number }).status === 401) signOut(null);
    else setError((e as Error).message);
  }, [signOut]);
  const refresh = useCallback(async () => {
    try { const [c, o] = await Promise.all([api("/cart", token), api<any[]>("/orders", token)]); setCart(c); setOrders(o); }
    catch (e) { fail(e); }
  }, [token, fail]);

  useEffect(() => { void refresh(); }, [refresh]);
  const active = orders.some((o) => !["DELIVERED", "CANCELLED"].includes(o.status));
  useEffect(() => { if (!active) return; const t = setInterval(refresh, 4000); return () => clearInterval(t); }, [active, refresh]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [entries, preview]);

  async function run(path: "/chat" | "/confirm", body: object, said: string) {
    if (busy) return;
    setBusy(true); setError("");
    setEntries((es) => [...es, { who: "you", text: said, tools: [] }, { who: "genie", text: "", tools: [] }]);
    const patch = (f: (e: Entry) => Entry) => setEntries((es) => [...es.slice(0, -1), f(es[es.length - 1]!)]);
    try {
      await stream(path, token, { sessionId: sessionId.current, ...body }, (ev) => {
        if (ev.type === "text") patch((e) => ({ ...e, text: e.text + ev.delta }));
        if (ev.type === "tool_start") patch((e) => ({ ...e, tools: [...e.tools, ev] }));
        if (ev.type === "tool_end") { patch((e) => ({ ...e, tools: e.tools.map((t) => (t.id === ev.id ? { ...t, ...ev, args: t.args, by: t.by } : t)) })); void refresh(); }
        if (ev.type === "preview") setPreview(ev.preview);
        if (ev.type === "order") setView("orders");
        if (ev.type === "error") setError(ev.message);
      });
    } catch (e) { fail(e); } finally { setBusy(false); void refresh(); }
  }
  const send = (text: string) => { if (!text.trim() || busy) return; setDraft(""); void run("/chat", { message: text.trim() }, text.trim()); };

  async function setQuantity(itemId: string, quantity: number) {
    setError("");
    try { setCart(await api(`/cart/items/${itemId}`, token, { method: "PATCH", body: { quantity } })); setPreview(null); }
    catch (e) { fail(e); }
  }
  async function cancel(id: string) {
    try { await api(`/orders/${id}/cancel`, token, { method: "POST" }); } catch (e) { fail(e); }
    void refresh();
  }

  const count = cart?.items.reduce((n: number, i: any) => n + i.quantity, 0) ?? 0;
  return (
    <div className={`app show-${view}`}>
      <header>
        <strong>Twiggy Genie</strong>
        <nav aria-label="Sections">
          {(["chat", "browse", "cart", "orders"] as const).map((v) => <button key={v} aria-current={view === v} onClick={() => setView(v)}>{label(v)}{v === "cart" && count ? ` (${count})` : ""}</button>)}
        </nav>
        <button className="link" onClick={async () => { await api("/auth/logout", token, { method: "POST" }).catch(() => {}); signOut(null); }}>Sign out</button>
      </header>

      <section className="chat" aria-label="Chat with Genie">
        <div className="log" aria-live="polite">
          {!entries.length && (
            <div className="starters">
              <h2>What are you hungry for?</h2>
              {["Something spicy under ₹300, no peanuts", "Chicken biryani for two", "A light Jain lunch"].map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}
            </div>
          )}
          {entries.map((e, i) => (
            <div key={i} className={`msg ${e.who}`}>
              {e.tools.map((t) => (
                <details key={t.id} className={`tool ${t.ok === false ? "failed" : ""}`}>
                  <summary><code>{t.name}</code> <span>{t.summary ?? "running…"}</span></summary>
                  <pre>{JSON.stringify(t.args, null, 2)}</pre>
                  <small>Called by {t.by === "model" ? "the assistant" : "the app"}{t.ms != null && `, ${t.ms} ms`}</small>
                </details>
              ))}
              {(e.text || (busy && i === entries.length - 1)) && <p>{e.text || "Thinking…"}</p>}
            </div>
          ))}
          <DemoNotice />
          {!preview && <ExternalApproval token={token} />}
          {preview && <Confirm preview={preview} busy={busy} onConfirm={(a) => run("/confirm", a, `Place order for ${rupees(preview.summary.total)}`)} onDismiss={() => setPreview(null)} />}
          <div ref={end} />
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <form className="composer" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Order, change your cart, or ask where your food is" aria-label="Message Genie" maxLength={1000} />
          <button className="primary" disabled={busy || !draft.trim()}>Send</button>
        </form>
      </section>

      {view === "browse" && <div className="browse"><Browse token={token} onCartChange={refresh} /></div>}

      <aside className="side">
        <section className="receipt" aria-label="Your cart">
          <h2>Your cart</h2>
          {!cart?.items.length ? <p className="muted">Empty. Ask Genie for a dish to start an order.</p> : <>
            <p className="muted">{cart.restaurant.name}, about {cart.etaMinutes} min{cart.etaEstimated ? " (estimated)" : ""}</p>
            <ul>{cart.items.map((i: any) => (
              <li key={i.id}>
                <span>{i.name}<small>{rupees(i.unitPrice)} each</small></span>
                <span className="stepper">
                  <button aria-label={`One less ${i.name}`} onClick={() => setQuantity(i.id, i.quantity - 1)} disabled={busy}>−</button>
                  <b>{i.quantity}</b>
                  <button aria-label={`One more ${i.name}`} onClick={() => setQuantity(i.id, i.quantity + 1)} disabled={busy || i.quantity >= 50}>+</button>
                </span>
                <span>{rupees(i.lineTotal)}</span>
              </li>
            ))}</ul>
            <dl>
              <dt>Subtotal</dt><dd>{rupees(cart.subtotal)}</dd>
              <dt>Tax (5%)</dt><dd>{rupees(cart.tax)}</dd>
              <dt>Delivery fee</dt><dd>{rupees(cart.deliveryFee)}</dd>
              <dt className="total">Total</dt><dd className="total">{rupees(cart.total)}</dd>
            </dl>
            {cart.budget.exceeded && <p className="warn">Over your {rupees(cart.budget.cap)} budget.</p>}
            {cart.problems.map((p: string) => <p key={p} className="error">{p}</p>)}
            {!preview && <button className="primary wide" disabled={busy} onClick={() => { setView("chat"); send("preview my cart"); }}>Review order</button>}
          </>}
        </section>
        <section className="orders" aria-label="Your orders">
          <h2>Your orders</h2>
          {!orders.length && <p className="muted">No orders yet.</p>}
          {orders.slice(0, 5).map((o) => (
            <article key={o.id}>
              <h3>{o.restaurantName}<span>{rupees(o.total)}</span></h3>
              <p>{label(o.status)}{!["DELIVERED", "CANCELLED"].includes(o.status) && `, due ${new Date(o.estimatedDeliveryAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`}</p>
              {o.status !== "CANCELLED" && (
                <ol className="track">{STEPS.map((s) => {
                  const at = o.timeline.find((t: any) => t.status === s)?.at;
                  return <li key={s} className={at ? "done" : ""}>{label(s)}{at && <time>{new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time>}</li>;
                })}</ol>
              )}
              {o.cancellable && <button className="link" onClick={() => cancel(o.id)}>Cancel order</button>}
            </article>
          ))}
        </section>
      </aside>
    </div>
  );
}

/** Orders previewed by another AI assistant over MCP are approved here, by the person. */
function ExternalApproval({ token }: { token: string }) {
  const [p, setP] = useState<any>(null);
  const load = () => api("/orders/pending", token).then((r) => setP(r.pending)).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, [token]);
  if (!p) return null;
  const extra = [p.requiresBudgetApproval && `over your ${rupees(p.budgetCap)} budget`, p.requiresHighValueApproval && "above ₹2,000"].filter(Boolean).join(" and ");
  const approve = () => api("/orders/approve", token, { body: { id: p.id, approveOverBudget: p.requiresBudgetApproval, approveHighValue: p.requiresHighValueApproval } }).then(load).catch(load);
  return (
    <section className="confirm">
      <p><strong>{p.restaurant.name}</strong>: {p.items.map((i: any) => `${i.quantity} × ${i.name}`).join(", ")}</p>
      {p.approved ? <p>Approved. Ask your assistant to place the order.</p>
        : <button className="primary wide" onClick={approve}>Approve {rupees(p.total)}{extra && ` (${extra})`}</button>}
    </section>
  );
}

/** A rule-based reply must never pass as an AI one. */
function DemoNotice() {
  const [offline, setOffline] = useState(false);
  useEffect(() => { agentHealth().then((h) => setOffline(h.provider === "offline")).catch(() => {}); }, []);
  return offline ? <p className="muted" role="status">Demo mode: replies come from a rule-based planner, not an AI model.</p> : null;
}

function Confirm({ preview, busy, onConfirm, onDismiss }: { preview: any; busy: boolean; onConfirm: (a: { approveOverBudget: boolean; approveHighValue: boolean }) => void; onDismiss: () => void }) {
  const [budgetOk, setBudgetOk] = useState(false);
  const [highOk, setHighOk] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { setBudgetOk(false); setHighOk(false); }, [preview]);
  const left = Math.max(0, Math.round((new Date(preview.expiresAt).getTime() - now) / 1000));
  const s = preview.summary;
  const ready = left > 0 && (!preview.requiresBudgetApproval || budgetOk) && (!preview.requiresHighValueApproval || highOk);
  return (
    <div className="confirm" role="group" aria-label="Confirm your order">
      <h3>Confirm your order from {s.restaurant.name}</h3>
      <ul>{s.items.map((i: any) => <li key={i.name}><span>{i.quantity} × {i.name}</span><span>{rupees(i.lineTotal)}</span></li>)}</ul>
      <p>Tax {rupees(s.tax)}, delivery {rupees(s.deliveryFee)}, about {s.etaMinutes} min.</p>
      {preview.requiresBudgetApproval && <label className="check"><input type="checkbox" checked={budgetOk} onChange={(e) => setBudgetOk(e.target.checked)} />I approve going over my {rupees(preview.budget.cap)} budget</label>}
      {preview.requiresHighValueApproval && <label className="check"><input type="checkbox" checked={highOk} onChange={(e) => setHighOk(e.target.checked)} />I approve an order above ₹2,000</label>}
      <button className="primary wide" disabled={busy || !ready} onClick={() => onConfirm({ approveOverBudget: budgetOk, approveHighValue: highOk })}>Place order for {rupees(s.total)}</button>
      <p className="muted">{left ? `Price held for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}.` : "This preview expired. Ask Genie to preview again."} <button className="link" onClick={onDismiss}>Not now</button></p>
    </div>
  );
}
