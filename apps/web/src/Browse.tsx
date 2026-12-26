import { useEffect, useState } from "react";
import { api } from "./api";

/** Restaurants, menus and dish details, all from the REST API (already filtered for the user's diet and allergies). */
export function Browse({ token, onCartChange }: { token: string; onCartChange: () => void }) {
  const [list, setList] = useState<any[] | null>(null);
  const [menu, setMenu] = useState<any>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load(work: () => Promise<void>) {
    setBusy(true); setError("");
    try { await work(); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  const search = () => load(async () => { setMenu(null); setList((await api(`/restaurants?${new URLSearchParams(query ? { query } : {})}`, token)).restaurants); });
  const open = (id: string) => load(async () => setMenu(await api(`/restaurants/${id}/menu`, token)));
  const add = (dishId: string) => load(async () => { await api("/cart/items", token, { body: { dishId } }); onCartChange(); });
  useEffect(() => { void search(); }, [token]);

  return (
    <section aria-label="Browse restaurants">
      <form className="composer" onSubmit={(e) => { e.preventDefault(); void search(); }}>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search restaurants" aria-label="Search restaurants" />
        <button className="primary" disabled={busy}>Search</button>
      </form>
      {busy && <p className="muted" role="status">Loading…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {menu ? <>
        <button className="link" onClick={() => setMenu(null)}>Back to restaurants</button>
        <h2>{menu.restaurant.name}</h2>
        {!menu.dishes.length && <p className="muted">No dishes here match your diet and allergies.</p>}
        {menu.dishes.map((d: any) => (
          <details key={d.id}>
            <summary>{d.name}, ₹{d.price}</summary>
            <p>{d.dietType}{d.jainFriendly ? ", Jain-friendly" : ""}. Spice {d.spiceLevel ?? "unknown"} of 5.</p>
            <p>Allergens: {Array.isArray(d.allergens) ? d.allergens.join(", ") || "none listed" : d.allergens}</p>
            <button className="primary" disabled={busy || !d.safeForYou} onClick={() => add(d.id)}>Add to cart</button>
          </details>
        ))}
      </> : <>
        {list?.length === 0 && <p className="muted">No open restaurants match.</p>}
        {list?.map((r) => (
          <article key={r.id}>
            <h3><button className="link" onClick={() => open(r.id)}>{r.name}</button></h3>
            <p className="muted">{r.cuisines.join(", ")} · rated {r.rating}{r.etaMinutes != null && ` · about ${r.etaMinutes} min`}</p>
          </article>
        ))}
      </>}
    </section>
  );
}
