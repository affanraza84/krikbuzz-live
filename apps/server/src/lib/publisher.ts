import type { WsBallMessage } from "@krikbuzz/shared";

export interface MatchEventPublisher {
  publishBall(message: WsBallMessage): Promise<void>;
}

/**
 * In-memory publisher for local dev/testing before Redis pub/sub hub is attached.
 */
export class InMemoryEventPublisher implements MatchEventPublisher {
  public readonly published: WsBallMessage[] = [];

  async publishBall(message: WsBallMessage): Promise<void> {
    this.published.push(message);
  }
}
