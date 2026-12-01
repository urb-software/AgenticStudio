// The resumed turn's message for a send-back and for a Follow-up that carries the open findings.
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
  foundLabel,
  untrustedSentence,
  type ReviewAsked,
} from './hand-over-text.js';

export interface ReviewMessageInput {
  /**
   * The resumed turn's own sentence, never a finding or the report: Studio's for a send-back, the
   * operator's text or Studio's own words for a Follow-up.
   */
  sentence: string;
  /** What the review found and its report; a send-back also has its round. */
  asked: ReviewAsked;
  /** The step's random code that delimits the untrusted block. */
  marker: string;
}

/**
 * What the review said, when this resumed turn is the work Phase of a send-back or the Phase a
 * Follow-up handed the open findings to, and so carries it in its message; `undefined` for any
 * other turn (a usage-limit or Answer resume, a review).
 */
export function findingsOfTurn(
  reason: ResumeReason,
  phase: RunPayload['phase'],
): ReviewAsked | undefined {
  const asked =
    reason === 'send_back' ? phase?.sendBack : reason === 'follow_up' ? phase?.followUp : undefined;
  return hasReview(asked) ? asked : undefined;
}

/**
 * The message a work Phase resumes with after a send-back or when a Follow-up hands it the open
 * findings, the same for both Providers: the sentence, then the report and findings in one
 * untrusted block within the hand-over bound; `notice` is the Run-log line for a cut.
 */
export function reviewMessage(input: ReviewMessageInput): { text: string; notice?: string } {
  const { marker, asked } = input;
  const shared = shareRoom(reviewParts(asked), PHASE_HAND_OVER_MAX_BYTES);
  const found =
    shared.findings === undefined ? '' : `${foundLabel(asked)}\n${shared.findings.text}\n`;
  const report =
    shared.report === undefined
      ? ''
      : `Review report:\n${shared.report.text}\n${found === '' ? '' : '\n'}`;
  const heading =
    asked.round === undefined
      ? "The operator's Follow-up:"
      : "Studio's instruction after a review:";
  const text =
    `${heading}\n\n${input.sentence}\n\n` +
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
