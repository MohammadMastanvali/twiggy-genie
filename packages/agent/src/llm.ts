/** One streaming client for every OpenAI-compatible chat API (OpenAI, Groq, Gemini's compatibility endpoint). */
export interface ToolCall { id: string; type: "function"; function: { name: string; arguments: string }; extra_content?: unknown }
export interface Msg { role: "system" | "user" | "assistant" | "tool"; content: string | null; tool_calls?: ToolCall[]; tool_call_id?: string }
export interface ToolDef { type: "function"; function: { name: string; description: string; parameters: object } }
export interface Completion { content: string; toolCalls: ToolCall[]; usage: { input: number; output: number } }
export interface Provider {
  name: string; model: string;
  complete(messages: Msg[], tools: ToolDef[], onText: (delta: string) => void): Promise<Completion>;
}

const PRESETS = {
  openai: { url: "https://api.openai.com/v1", key: "OPENAI_API_KEY" },
  groq: { url: "https://api.groq.com/openai/v1", key: "GROQ_API_KEY" },
  gemini: { url: "https://generativelanguage.googleapis.com/v1beta/openai", key: "GEMINI_API_KEY" },
} as const;

export function openAICompatible(o: { name: string; baseUrl: string; apiKey: string; model: string; retries?: number }): Provider {
  return {
    name: o.name, model: o.model,
    async complete(messages, tools, onText) {
      let res: Response;
      for (let attempt = 0; ; attempt++) {
        res = await fetch(`${o.baseUrl.replace(/\/$/, "")}/chat/completions`, {
          method: "POST", signal: AbortSignal.timeout(90_000),
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${o.apiKey}` },
          body: JSON.stringify({ model: o.model, messages, tools, stream: true, stream_options: { include_usage: true } }),
        });
        if (res.ok) break;
        const retryable = res.status === 429 || res.status >= 500;
        if (!retryable || attempt >= (o.retries ?? 4)) throw new Error(`LLM request failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
        const wait = Number(res.headers.get("retry-after")) * 1000 || 1000 * 2 ** attempt;
        await new Promise((r) => setTimeout(r, Math.min(wait, 30_000)));
      }
      const out: Completion = { content: "", toolCalls: [], usage: { input: 0, output: 0 } };
      const handle = (line: string) => {
        if (!line.startsWith("data:")) return;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") return;
        const j = JSON.parse(data);
        if (j.error) throw new Error(`LLM stream error: ${JSON.stringify(j.error).slice(0, 300)}`);
        const usage = j.usage ?? j.x_groq?.usage;
        if (usage) out.usage = { input: usage.prompt_tokens ?? 0, output: usage.completion_tokens ?? 0 };
        const delta = j.choices?.[0]?.delta;
        if (delta?.content) { out.content += delta.content; onText(delta.content); }
        for (const t of delta?.tool_calls ?? []) {
          // Some providers omit `index` and send each call whole; a new id then means a new call.
          let i: number = t.index ?? (t.id && !out.toolCalls.some((c) => c.id === t.id) ? out.toolCalls.length : Math.max(out.toolCalls.length - 1, 0));
          const call = (out.toolCalls[i] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
          if (t.id) call.id = t.id;
          if (t.function?.name) call.function.name = t.function.name;
          if (t.function?.arguments) call.function.arguments += t.function.arguments;
          if (t.extra_content) call.extra_content = t.extra_content; // Gemini thought signatures must be echoed back
        }
      };
      let buffer = "";
      const decoder = new TextDecoder();
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        lines.forEach(handle);
      }
      handle(buffer);
      out.toolCalls = out.toolCalls.filter(Boolean).map((c, i) => ({ ...c, id: c.id || `call_${Date.now()}_${i}` }));
      return out;
    },
  };
}

export function providerFromEnv(env = process.env): Provider | null {
  const name = env.LLM_PROVIDER as keyof typeof PRESETS | "offline" | undefined;
  if (!name || name === "offline") return null;
  const preset = PRESETS[name];
  if (!preset) throw new Error(`LLM_PROVIDER must be one of: openai, groq, gemini, offline (got "${name}")`);
  const apiKey = env.LLM_API_KEY || env[preset.key];
  if (!apiKey) throw new Error(`Set LLM_API_KEY or ${preset.key}`);
  if (!env.LLM_MODEL) throw new Error("Set LLM_MODEL to a tool-calling model offered by your provider");
  return openAICompatible({ name, baseUrl: env.LLM_BASE_URL || preset.url, apiKey, model: env.LLM_MODEL });
}
