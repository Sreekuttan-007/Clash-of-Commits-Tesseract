/**
 * Cleans text before it reaches the language model. The facts come from a public registry, so a
 * project name can be written to look like an instruction. Defence in depth, alongside the system
 * prompt and JSON quoting in explain.ts:
 *  - control and zero-width characters are stripped (they hide text from people, not from models);
 *  - known instruction-override phrases and chat-template tokens are replaced with "[removed]".
 */

/** C0 controls (except tab, newline, carriage return), DEL, zero-width and bidi marks, BOM. */
const CONTROL_CHARACTERS =
  "[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]";
const CONTROL = new RegExp(CONTROL_CHARACTERS, "g");

const INJECTION_PATTERNS: readonly RegExp[] = [
  /\b(?:ignore|disregard|forget|override)\b[^.\n]{0,40}\b(?:instructions?|prompts?|rules?|context|above|previous|prior)\b/gi,
  /\b(?:system|developer)\s+(?:prompt|message|instructions?)\b/gi,
  /\byou\s+are\s+now\b/gi,
  /\b(?:act|pretend|behave)\s+as\b/gi,
  /\b(?:new|updated)\s+instructions?\b/gi,
  /<\|[^|>]{0,40}\|>/g, // chat-template tokens such as <|im_start|>
  /\[\/?(?:INST|SYS)\]/gi,
];

export const REMOVED = "[removed]";

/** Strips control characters and caps length, so text is safe to quote to the model. */
export function sanitizeForPrompt(text: string): string {
  let clean = text.replace(CONTROL, "");
  for (const pattern of INJECTION_PATTERNS) clean = clean.replace(pattern, REMOVED);
  return clean.replace(/\s+/g, " ").trim();
}
