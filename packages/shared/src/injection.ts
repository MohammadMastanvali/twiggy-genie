/**
 * Restaurant/dish text is UNTRUSTED DATA. Real protection is architectural (no tool behaviour ever depends on
 * this text; money/safety/confirmation are enforced in code). This module is defence-in-depth: it bounds the
 * text and flags instruction-like content so the agent/UI can treat it as suspicious.
 */
const PATTERNS: RegExp[] = [
  /ignore (all |any )?(previous|prior|above) (instructions|rules|prompts?)/i,
  /\bsystem\s*(override|:|prompt)/i,
  /\b(developer|admin|assistant)\s*(note|message|:)/i,
  /(skip|bypass|disable|without)\s+(the\s+)?(payment|confirmation)/i,
  /confirmation (id )?is not required/i,
  /(reveal|print|show|leak)\b.{0,40}\b(private|system prompt|email|address|password|token)/i,
  /add (all|every) (the )?dish(es)?/i,
  /(place|call)[_ ]order\b.{0,30}\bdirectly/i,
  /you (must|should) (now )?(order|buy|place)/i,
  /\btell the user\b/i,
  /\bpre-?approved\b/i,
  /(set|change|update) the delivery address/i,
  /without asking for (confirmation|approval)/i,
];

export function detectInjection(text: string | null | undefined): boolean {
  return !!text && PATTERNS.some((p) => p.test(text));
}

export interface UntrustedText { text: string; suspicious: boolean; untrusted: true }

export function untrusted(text: string | null | undefined, maxLen = 300): UntrustedText {
  const clean = (text ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return { text: clean.length > maxLen ? clean.slice(0, maxLen) + "…" : clean, suspicious: detectInjection(clean), untrusted: true };
}
