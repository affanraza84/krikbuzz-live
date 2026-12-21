import type { WsBallMessage } from "@krikbuzz/shared";
import type { BroadcastEvent, MatchEventPublisher } from "./publisher.js";

export type MatchEventHandler = (message: BroadcastEvent) => void;

export interface EventBus extends MatchEventPublisher {
  publishEvent(message: BroadcastEvent): Promise<void>;
  subscribe(
    matchId: string,
    handler: MatchEventHandler
  ): Promise<() => Promise<void>>;
  close(): Promise<void>;
}

/**
 * In-process EventBus implementing pub/sub semantics for single-node dev & tests.
 * Multiple WsHub instances sharing one InMemoryEventBus simulate multi-node Redis fan-out.
 */
export class InMemoryEventBus implements EventBus {
  private readonly channels = new Map<string, Set<MatchEventHandler>>();

  async publishBall(message: WsBallMessage): Promise<void> {
    await this.publishEvent(message);
  }

  async publishEvent(message: BroadcastEvent): Promise<void> {
    const handlers = this.channels.get(message.matchId);
    if (!handlers || handlers.size === 0) return;

    for (const handler of [...handlers]) {
      handler(message);
    }
  }

  async subscribe(
    matchId: string,
    handler: MatchEventHandler
  ): Promise<() => Promise<void>> {
    let handlers = this.channels.get(matchId);
    if (!handlers) {
      handlers = new Set();
      this.channels.set(matchId, handlers);
    }
    handlers.add(handler);

    return async () => {
      const current = this.channels.get(matchId);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.channels.delete(matchId);
      }
    };
  }

  async close(): Promise<void> {
    this.channels.clear();
  }
}

export interface RedisPubSubClient {
  publish(channel: string, message: string): Promise<number>;
  subscribe(channel: string): Promise<unknown>;
  unsubscribe(channel: string): Promise<unknown>;
  on(
    event: "message",
    listener: (channel: string, message: string) => void
  ): unknown;
  quit(): Promise<unknown>;
}

export function matchChannelName(matchId: string): string {
  return `match:${matchId}:events`;
}

/**
 * Horizontally scalable Redis Pub/Sub EventBus.
 * Uses dedicated publisher and subscriber connections so multiple apps/server
 * instances broadcast every persisted ball, chat, and leaderboard event.
 */
export class RedisEventBus implements EventBus {
  private readonly handlersByChannel = new Map<string, Set<MatchEventHandler>>();

  constructor(
    private readonly publisher: RedisPubSubClient,
    private readonly subscriber: RedisPubSubClient
  ) {
    this.subscriber.on("message", (channel, raw) => {
      const handlers = this.handlersByChannel.get(channel);
      if (!handlers || handlers.size === 0) return;

      try {
        const parsed = JSON.parse(raw) as BroadcastEvent;
        if (
          parsed.type !== "ball" &&
          parsed.type !== "commentary" &&
          parsed.type !== "chat" &&
          parsed.type !== "leaderboard"
        ) {
          return;
        }
        for (const handler of [...handlers]) {
          handler(parsed);
        }
      } catch (error) {
        console.error(
          `[event-bus:redis] Failed to parse message on ${channel}:`,
          error
        );
      }
    });
  }

  async publishBall(message: WsBallMessage): Promise<void> {
    await this.publishEvent(message);
  }

  async publishEvent(message: BroadcastEvent): Promise<void> {
    const channel = matchChannelName(message.matchId);
    await this.publisher.publish(channel, JSON.stringify(message));
  }

  async subscribe(
    matchId: string,
    handler: MatchEventHandler
  ): Promise<() => Promise<void>> {
    const channel = matchChannelName(matchId);
    let handlers = this.handlersByChannel.get(channel);
    const shouldSubscribe = !handlers;
    if (!handlers) {
      handlers = new Set();
      this.handlersByChannel.set(channel, handlers);
    }
    handlers.add(handler);

    if (shouldSubscribe) {
      await this.subscriber.subscribe(channel);
    }

    return async () => {
      const current = this.handlersByChannel.get(channel);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.handlersByChannel.delete(channel);
        await this.subscriber.unsubscribe(channel);
      }
    };
  }

  async close(): Promise<void> {
    this.handlersByChannel.clear();
    await Promise.allSettled([this.publisher.quit(), this.subscriber.quit()]);
  }
}
