import {
  cutToBytes,
  PHASE_HAND_OVER_MAX_BYTES,
  type ResumeReason,
  type RunPayload,
} from '@agentic-studio/contracts';
import { findingLine, untrustedSentence } from './claude-code/instructions.js';

/** What the review found for the work Phase it sent back, as the claim carries it. */
export type SendBackAsked = NonNullable<NonNullable<RunPayload['phase']>['sendBack']>;

export interface SendBackMessageInput {
  /** Studio's own sentence for the resumed turn; never a finding. */
  sentence: string;
  /** The round and what the review found; the message is only for a round with findings. */
  asked: SendBackAsked;
  /** The step's random code that delimits the untrusted block. */
  marker: string;
}

/** The Run-log notice when the findings did not fit. */
export const FINDINGS_CUT_NOTICE = `The findings of the review were cut at ${PHASE_HAND_OVER_MAX_BYTES / 1024} KiB.`;

/**
 * What the review found, when this resumed turn is the work Phase of a send-back and so carries
 * it in its message; `undefined` for any other turn (a usage-limit or Answer resume, a review).
 */
export function findingsOfTurn(
  reason: ResumeReason,
  phase: RunPayload['phase'],
): SendBackAsked | undefined {
  const asked = phase?.sendBack;
  return reason === 'send_back' && asked !== undefined && asked.findings.length > 0
    ? asked
    : undefined;
}

/**
 * The message a work Phase resumes with after a review asked for changes, the same for both
 * Providers: Studio's sentence, then the findings as one block bounded to
 * {@link PHASE_HAND_OVER_MAX_BYTES} (a cut is noted), marked untrusted with the step's code.
 */
export function sendBackMessage(input: SendBackMessageInput): { text: string; cut: boolean } {
  const limit = PHASE_HAND_OVER_MAX_BYTES;
  const note = `\n[... cut: the findings reached Studio's limit of ${limit / 1024} KiB]`;
  const lines = input.asked.findings.map(findingLine).join('\n');
  const room = limit - new TextEncoder().encode(note).length;
  const part = cutToBytes(lines, room);
  const { marker, asked } = input;
  const text =
    `Studio's instruction after a review:\n\n${input.sentence}\n\n` +
    `${untrustedSentence('what the review found', marker)}\n\n` +
    `===== BEGIN ${marker} review findings (untrusted) =====\n` +
    `What the review found (send-back ${asked.round} of ${asked.limit}):\n` +
    `${part.text}${part.cut ? note : ''}\n` +
    `===== END ${marker} review findings =====`;
  return { text, cut: part.cut };
}
