/** How far a typed wallet address has gone toward linking the login chain. */

export const ADDRESS_HEX_LENGTH = 40;
/** A single change that adds more characters than this is treated as a paste. */
export const PASTE_JUMP = 8;

/** Valid hex characters after a leading 0x, as a share of a full address (0 to 1). */
export function addressProgress(value: string): number {
  const trimmed = value.trim();
  const body = /^0x/i.test(trimmed) ? trimmed.slice(2) : trimmed.startsWith("0") ? "" : null;
  if (body === null) return 0;
  const match = /^[0-9a-fA-F]*/.exec(body);
  const hex = match ? match[0].length : 0;
  return Math.min(hex, ADDRESS_HEX_LENGTH) / ADDRESS_HEX_LENGTH;
}

/** Number of blocks that should be linked for a progress value. */
export function linkedBlocks(progress: number, blocks: number): number {
  return Math.round(Math.min(1, Math.max(0, progress)) * blocks);
}

/** True when the input grew by a paste-sized jump in one change. */
export function isPasteJump(previous: string, next: string): boolean {
  return next.length - previous.length > PASTE_JUMP;
}
