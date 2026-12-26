/**
 * OFFLINE DEMO PLANNER. NOT an LLM and NOT intelligent: keyword rules that emit the same tool calls a model would.
 * It exists so the full stack can be run, tested and demonstrated without an API key.
 */
import type { Completion, Msg, Provider } from "./llm.js";
import { updateStated } from "./constraints.js";

const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10 };
const CUISINES = ["South Indian", "North Indian", "Chinese", "Street Food", "Healthy", "Seafood", "Biryani", "Desserts"];
const FILLER = /\b(order|get|me|i|want|some|something|a|an|the|please|for|food|meal|lunch|dinner|breakfast|light|jain|veg|vegetarian|spicy|dessert|under|below|within|that|arrives|in|minutes|no|without|allergic|to|am|is|free|gluten|dairy|peanuts?|soy|egg-free|office|nice|make|it|from|whatever|they|recommend|of|and|with)\b/gi;

export function offlinePlanner(): Provider {
  let n = 0;
  return {
    name: "offline", model: "rule-based-demo-planner",
    async complete(messages, _tools, onText): Promise<Completion> {
      const lastUser = messages.map((m) => m.role).lastIndexOf("user");
      const text = messages[lastUser]!.content ?? "";
      const done = messages.slice(lastUser + 1);
      const calls = done.flatMap((m) => m.tool_calls ?? []);
      const results = done.filter((m: Msg) => m.role === "tool").map((m) => JSON.parse(m.content!));
      const last = calls.at(-1)?.function.name;
      const data = results.at(-1);
      const call = (name: string, args: object): Completion => ({ content: "", usage: { input: 0, output: 0 }, toolCalls: [{ id: `off_${n++}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
      const say = (content: string): Completion => { onText(content); return { content, toolCalls: [], usage: { input: 0, output: 0 } }; };

      const stated = updateStated({ avoidAllergens: [] }, text);
      const count = /\b(\d{1,2}|one|two|three|four|five|ten)\b(?!\s*(min|minutes))/i.exec(text.replace(/(under|below|within|from [A-Za-z ]+)\s*\d+/gi, ""))?.[1]?.toLowerCase();
      const qty = count ? NUM[count] ?? Number(count) : 1;

      if (!last) {
        if (/\b(track|where is|status)\b/i.test(text)) return call("track_order", {});
        if (/\bcancel\b.*\border\b/i.test(text)) return call("track_order", {});
        if (/\b(make it|remove|change)\b|\b(show|view|preview)\b|\bcart\b/i.test(text)) return call("view_cart", {});
        const cuisine = /\bdessert/i.test(text) ? "Desserts" : CUISINES.find((c) => new RegExp(`\\b${c}\\b`, "i").test(text));
        const from = /\bfrom ([A-Z][A-Za-z]+(?: [A-Z][A-Za-z]+)* \d+)/.exec(text)?.[1];
        const dish = text.replace(from ?? "\0", "").replace(new RegExp(cuisine ?? "\0", "i"), "").replace(FILLER, " ").replace(/[^a-z ]/gi, " ").replace(/\b(one|two|three|four|five|ten|people|s)\b/gi, " ").trim().replace(/\s+/g, " ").replace(/(biryani|curry|dosa|roll)s\b/i, "$1");
        const generic = /\b(spicy|jain|food|lunch|dinner|breakfast)\b/i.test(text);
        if (!cuisine && !from && !dish && !generic) return say("Happy to help. What would you like to eat: a cuisine or a dish, and any budget?");
        return call("search_restaurants", {
          ...(from ? { query: from } : {}), ...(cuisine ? { cuisine } : {}), ...(dish ? { dish } : {}),
          ...(/\bspicy\b/i.test(text) ? { minSpice: 3 } : {}), ...(stated.maxEtaMinutes ? { maxEtaMinutes: stated.maxEtaMinutes } : {}),
          ...(stated.budget ? { maxPrice: stated.budget } : {}), limit: 10,
        });
      }
      if (last === "search_restaurants") {
        const fits = (r: any, d: any) => (!stated.budget || d.price * qty * 1.05 + Math.round(20 + 6 * r.distanceKm) <= stated.budget)
          && (!stated.maxEtaMinutes || d.prepMinutes + Math.ceil((r.distanceKm / 20) * 60) <= stated.maxEtaMinutes);
        for (const r of data?.restaurants ?? []) {
          const d = r.matchingDishes.find((x: any) => fits(r, x));
          if (d) return call("add_to_cart", { dishId: d.id, quantity: qty });
        }
        return say("I couldn't find that in a form that is safe for you and fits your limits. Would you like to try a different dish or cuisine?");
      }
      if (last === "view_cart") {
        const item = data?.items?.[0];
        if (!item) return say("Your cart is empty. Which dish would you like?");
        if (/\bremove\b/i.test(text)) return call("add_to_cart", { dishId: item.dishId, quantity: 0, mode: "set" });
        if (count) return call("add_to_cart", { dishId: item.dishId, quantity: qty, mode: "set" });
        return call("preview_order", {});
      }
      if (last === "track_order") {
        if (data?.error) return say(data.message ?? "I couldn't find that order.");
        if (/\bcancel\b/i.test(text)) return call("cancel_order", { orderId: data.id });
        return say(`Your order from ${data.restaurantName} is ${data.status.replaceAll("_", " ").toLowerCase()}.`);
      }
      if (last === "cancel_order") return say(data?.error ? data.message : "Your order is cancelled.");
      if (data?.error) return say(data.message ?? "That didn't work.");
      return say(last === "add_to_cart" ? "Your cart is updated." : "Here is your cart.");
    },
  };
}
