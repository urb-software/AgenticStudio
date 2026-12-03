import { describe, expect, it, vi } from 'vitest';
import { EventStreamAnswer } from '../rpc-answer.js';

const answer = (id: number) => `data: {"jsonrpc":"2.0","id":${id},"result":{"ok":true}}`;

describe('EventStreamAnswer', () => {
  it.each([
    ['LF', '\n'],
    ['CRLF', '\r\n'],
  ])('finds the answer once its event ends, however the %s end is split', (_name, eol) => {
    const text = `${answer(1)}${eol}${eol}`;
    for (let cut = 1; cut < text.length; cut += 1) {
      const stream = new EventStreamAnswer(1);
      const first = stream.push(text.slice(0, cut));
      const second = stream.push(text.slice(cut));
      expect(first || second, `split at ${cut}`).toBe(true);
      expect(stream.answer?.result).toEqual({ ok: true });
    }
  });

  it('does not find the answer before the blank line that ends its event', () => {
    const stream = new EventStreamAnswer(1);

    expect(stream.push(`${answer(1)}\n`)).toBe(false);
    expect(stream.push('\n')).toBe(true);
  });

  it('skips notifications, comments, bad JSON and answers to other requests', () => {
    const stream = new EventStreamAnswer(2);

    expect(
      stream.push(
        ': hi\n\ndata: {"jsonrpc":"2.0","method":"x"}\n\ndata: nope\n\n' +
          `${answer(1)}\n\n${answer(3)}\n\n`,
      ),
    ).toBe(false);
    expect(stream.push(`${answer(2)}\n\n`)).toBe(true);
  });

  it('joins the data lines of one event', () => {
    const stream = new EventStreamAnswer(1);

    stream.push('data: {"jsonrpc":"2.0","id":1,\ndata: "result":{"a":1}}\n\n');

    expect(stream.answer?.result).toEqual({ a: 1 });
  });

  it('finishes an event the stream ended without a blank line after', () => {
    const stream = new EventStreamAnswer(1);

    expect(stream.push(answer(1))).toBe(false);
    expect(stream.finish()?.result).toEqual({ ok: true });
  });

  it('parses each event once, however many arrive', () => {
    const parse = vi.spyOn(JSON, 'parse');
    const stream = new EventStreamAnswer(1);
    const note = 'data: {"jsonrpc":"2.0","method":"notifications/message","params":{}}\n\n';
    parse.mockClear();

    for (let index = 0; index < 2000; index += 1) stream.push(note);
    stream.push(`${answer(1)}\n\n`);

    expect(parse.mock.calls.length).toBe(2001);
    parse.mockRestore();
  });
});
