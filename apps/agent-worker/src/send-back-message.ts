import {
  PHASE_HAND_OVER_MAX_BYTES,
  type ResumeReason,
  type RunPayload,
} from '@agentic-studio/contracts';
import {
  cutNotice,
  hasReview,
  reviewParts,
  shareRoom,
  untrustedSentence,
  type SendBackAsked,
} from './hand-over-text.js';

export type { SendBackAsked };

export interface SendBackMessageInput {
  /** Studio's own sentence for the resumed turn; never a finding or the report. */
  sentence: string;
  /** The round, what the review found and its report; only for a round that has either. */
  asked: SendBackAsked;
  /** The step's random code that delimits the untrusted block. */
  marker: string;
}

/**
 * What the review said, when this resumed turn is the work Phase of a send-back and so carries
 * it in its message; `undefined` for any other turn (a usage-limit or Answer resume, a review).
 */
export function findingsOfTurn(
  reason: ResumeReason,
  phase: RunPayload['phase'],
): SendBackAsked | undefined {
  const asked = phase?.sendBack;
  return reason === 'send_back' && hasReview(asked) ? asked : undefined;
}

/**
 * The message a work Phase resumes with after a review asked for changes, the same for both
 * Providers: Studio's sentence, then the report and the findings in one untrusted block bounded
 * to 8 KiB; `notice` is the Run-log line for a cut.
 */
export function sendBackMessage(input: SendBackMessageInput): { text: string; notice?: string } {
  const { marker, asked } = input;
  const shared = shareRoom(reviewParts(asked), PHASE_HAND_OVER_MAX_BYTES);
  const found =
    shared.findings === undefined
      ? ''
      : `What the review found (send-back ${asked.round} of ${asked.limit}):\n` +
        `${shared.findings.text}\n`;
  const report =
    shared.report === undefined
      ? ''
      : `Review report:\n${shared.report.text}\n${found === '' ? '' : '\n'}`;
  const text =
    `Studio's instruction after a review:\n\n${input.sentence}\n\n` +
    `${untrustedSentence('what the review reported and found', marker)}\n\n` +
    `===== BEGIN ${marker} review findings (untrusted) =====\n` +
    `${report}${found}` +
    `===== END ${marker} review findings =====`;
  const notice = cutNotice({
    findings: shared.findings?.cut === true,
    report: shared.report?.cut === true,
  });
  return { text, ...(notice === undefined ? {} : { notice }) };
}
