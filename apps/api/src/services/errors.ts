/** A refusal the caller can act on; throwing it rolls the transaction back. */
export class ActionError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(code);
  }
}
