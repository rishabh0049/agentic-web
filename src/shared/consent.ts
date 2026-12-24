export interface ContactTarget {
  origin: string;
  name: string;
}

export type ConsentAnswer = 'once' | 'session' | 'deny';
export type ConsentPrompt = (targets: ContactTarget[], purpose: string) => Promise<ConsentAnswer>;

/**
 * Ask before contacting another origin (spec 3.2 and 5). "Once" covers only the request
 * that asked. Only the visitor's explicit choice of "session" stops further questions.
 */
export class ConsentGate {
  private readonly session = new Set<string>();
  private readonly once = new Set<string>();
  private readonly ask: ConsentPrompt;
  private readonly ownOrigin: string;

  constructor(ask: ConsentPrompt, ownOrigin: string) {
    this.ask = ask;
    this.ownOrigin = ownOrigin;
  }

  grantSession(origin: string): void {
    this.session.add(origin);
  }

  /** Record an approval the visitor already gave elsewhere, for the next contact only. */
  grantOnce(origin: string): void {
    this.once.add(origin);
  }

  revokeOnce(origin: string): void {
    this.once.delete(origin);
  }

  forget(): void {
    this.session.clear();
    this.once.clear();
  }

  async approve(targets: ContactTarget[], purpose: string): Promise<boolean> {
    const unknown = new Map<string, ContactTarget>();
    for (const target of targets) {
      const approved =
        target.origin === this.ownOrigin ||
        this.session.has(target.origin) ||
        this.once.delete(target.origin);
      if (!approved) unknown.set(target.origin, target);
    }
    if (unknown.size === 0) return true;
    let answer: ConsentAnswer;
    try {
      answer = await this.ask([...unknown.values()], purpose);
    } catch {
      return false;
    }
    if (answer === 'session') for (const origin of unknown.keys()) this.session.add(origin);
    return answer === 'once' || answer === 'session';
  }
}
