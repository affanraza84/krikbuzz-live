import type {
  WsBallMessage,
  WsChatMessage,
  WsCommentaryMessage,
  WsLeaderboardMessage,
} from "@krikbuzz/shared";

export type BroadcastEvent =
  | WsBallMessage
  | WsCommentaryMessage
  | WsChatMessage
  | WsLeaderboardMessage;

export interface MatchEventPublisher {
  publishBall(message: WsBallMessage): Promise<void>;
  publishEvent?(message: BroadcastEvent): Promise<void>;
}

/**
 * In-memory publisher for local dev/testing before Redis pub/sub hub is attached.
 */
export class InMemoryEventPublisher implements MatchEventPublisher {
  public readonly published: WsBallMessage[] = [];
  public readonly events: BroadcastEvent[] = [];

  async publishBall(message: WsBallMessage): Promise<void> {
    this.published.push(message);
    this.events.push(message);
  }

  async publishEvent(message: BroadcastEvent): Promise<void> {
    this.events.push(message);
    if (message.type === "ball") {
      this.published.push(message);
    }
  }
}
