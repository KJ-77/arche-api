/** What went wrong, in business terms. The HTTP layer decides which status each kind gets. */
export type DomainErrorKind = 'not_found' | 'conflict' | 'forbidden';

export class DomainError extends Error {
  override readonly name = 'DomainError';

  constructor(
    readonly kind: DomainErrorKind,
    /** Stable and machine-readable: clients branch on this, never on the message. */
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
