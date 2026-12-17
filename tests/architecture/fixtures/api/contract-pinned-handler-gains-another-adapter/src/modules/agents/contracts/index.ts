export const AGENT_RESOLUTIONS = Symbol('AGENT_RESOLUTIONS');

export interface AgentResolutions {
  resolveForRun(name: string): Promise<string | null>;
  resolveAt(commit: string, name: string): Promise<string | null>;
}
