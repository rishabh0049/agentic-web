/** The parts of the official browser runtime that these sites use. */
export interface ReviewItem {
  action: string;
  origin: string;
  effect: string;
  arguments: Record<string, unknown>;
}

export interface ConsentInfo {
  kind: string;
  peerLabel: string;
  peerOrigin: string;
  requestText?: string;
}

export interface Engine {
  mockLLM?: boolean;
  publisherFundedLLM?: boolean;
  byokKey?: string;
  /** Peers the visitor chose to always allow. */
  consent: { clear(): void };
  resetHistory(): void;
  onActionConfirm: (items: ReviewItem[]) => Promise<boolean>;
  onConsent: (info: ConsentInfo) => Promise<string>;
  /**
   * Called before every contact with another site. It reaches onConsent only when the
   * visitor has not already chosen "Always allow", so checks that must always run go here.
   */
  requestConsent: (info: ConsentInfo, composition?: unknown) => Promise<string>;
}

export interface ActionDefinition {
  name: string;
  description: string;
  effect: 'read' | 'write' | 'irreversible';
  availability?: 'local-only' | 'bridge';
  callerOrigins?: string[];
  inputSchema: Record<string, unknown>;
  execute: (args: Record<string, unknown>) => unknown;
}

export interface ActionRegistry {
  register(definition: ActionDefinition): unknown;
}
