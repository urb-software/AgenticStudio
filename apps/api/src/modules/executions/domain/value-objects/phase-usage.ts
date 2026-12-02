import type { UsageCell } from '../repositories/run-repository.js';
import type { PartUsage } from './part-usage.js';
import type { RoundUsage } from './round-usage.js';
import { RunUsage } from './run-usage.js';
import type { RunUsageRecording } from './run-usage-recording.js';
import { UsageTotals } from './usage-totals.js';

/** The Token usage of a Workflow Run per Phase, part and round; `null` where no Run step ran. */
export class PhaseUsage {
  private constructor(
    private readonly tracked: boolean,
    private readonly cells: readonly UsageCell[],
  ) {}

  static of(recording: RunUsageRecording, cells: readonly UsageCell[]): PhaseUsage {
    return new PhaseUsage(recording.tracked, cells);
  }

  /** Every part and round of the Phase. */
  phase(position: number): RunUsage | null {
    return this.sum(this.cells.filter((cell) => cell.position === position));
  }

  /** The parts the Phase took a Run step in, oldest first; a step without a part is in none. */
  parts(position: number): readonly PartUsage[] {
    if (!this.tracked) return [];
    const own = this.cells.filter((cell) => cell.position === position && cell.part !== null);
    const numbers = [...new Set(own.map((cell) => cell.part!))].sort((a, b) => a - b);
    return numbers.map((part) => {
      const rounds = this.rounds(position, part);
      return {
        part,
        usage: this.sum(own.filter((cell) => cell.part === part))!,
        rounds,
      };
    });
  }

  /** Every round of one part the Phase took a Run step in, oldest first. */
  rounds(position: number, part: number): readonly RoundUsage[] {
    const inPart = this.cells.filter(
      (cell) => cell.position === position && cell.part === part && cell.round !== null,
    );
    const numbers = [...new Set(inPart.map((cell) => cell.round!))].sort((a, b) => a - b);
    return numbers.flatMap((round) => {
      const own = this.cellsOf(position, part, round);
      const usage = this.sum(own);
      if (usage === null) return [];
      return [
        {
          round,
          usage,
          firstStep: Math.min(...own.map((cell) => cell.firstStep)),
          steps: own.reduce((sum, cell) => sum + cell.steps, 0),
        },
      ];
    });
  }

  /** One round of one part of the Phase. */
  round(position: number, part: number, round: number): RunUsage | null {
    return this.sum(this.cellsOf(position, part, round));
  }

  private cellsOf(position: number, part: number, round: number): UsageCell[] {
    return this.cells.filter(
      (cell) => cell.position === position && cell.part === part && cell.round === round,
    );
  }

  private sum(cells: readonly UsageCell[]): RunUsage | null {
    if (!this.tracked || cells.length === 0) return null;
    // The steps that were lost without being stored belong to the Run, not to a Phase.
    return RunUsage.of({ tracked: true, stepsWithoutFigures: 0 }, UsageTotals.of(cells).totals);
  }
}
