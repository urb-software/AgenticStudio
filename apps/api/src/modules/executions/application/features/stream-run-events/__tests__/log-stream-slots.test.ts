import { describe, expect, it } from 'vitest';
import { LogStreamSlots } from '../log-stream-slots.js';

const slots = (perSession: number, total: number) =>
  new LogStreamSlots({
    maxBytes: 1,
    keepAliveMs: 1,
    streamsPerSession: perSession,
    streamsTotal: total,
  });

describe('LogStreamSlots', () => {
  it('allows a set number of streams per session', () => {
    const limit = slots(2, 10);
    const first = limit.acquire('a');
    expect(first).not.toBeNull();
    expect(limit.acquire('a')).not.toBeNull();
    expect(limit.acquire('a')).toBeNull();
    expect(limit.acquire('b')).not.toBeNull();

    first!();
    expect(limit.acquire('a')).not.toBeNull();
  });

  it('allows a set number of streams in total, across sessions', () => {
    const limit = slots(5, 2);
    const release = limit.acquire('a')!;
    limit.acquire('b');
    expect(limit.acquire('c')).toBeNull();

    release();
    release();
    expect(limit.acquire('c')).not.toBeNull();
    expect(limit.acquire('d')).toBeNull();
  });

  it('takes the limit of the caller, and still counts every holder toward the total', () => {
    const limit = slots(2, 6);
    const held = Array.from({ length: 5 }, () => limit.acquire('token', 5));
    expect(held.every((release) => release !== null)).toBe(true);
    expect(limit.acquire('token', 5)).toBeNull();
    expect(limit.acquire('other', 5)).not.toBeNull();
    expect(limit.acquire('another', 5)).toBeNull();

    held[0]!();
    expect(limit.acquire('another', 5)).not.toBeNull();
  });

  it('counts the slots of two API tokens apart, by token id, and frees them on release', () => {
    const limit = slots(2, 20);
    const first = Array.from({ length: 5 }, () => limit.acquire('api-token:id-1', 5)!);
    expect(limit.acquire('api-token:id-1', 5)).toBeNull();
    const second = Array.from({ length: 5 }, () => limit.acquire('api-token:id-2', 5)!);
    expect(limit.acquire('api-token:id-2', 5)).toBeNull();

    first.forEach((release) => release());
    first.forEach((release) => release());
    expect(limit.acquire('api-token:id-1', 5)).not.toBeNull();
    expect(limit.acquire('api-token:id-2', 5)).toBeNull();
    second.forEach((release) => release());
    expect(limit.acquire('api-token:id-2', 5)).not.toBeNull();
  });
});
