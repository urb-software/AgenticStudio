export const REPOSITORY_DISCONNECT_STEPS = Symbol('REPOSITORY_DISCONNECT_STEPS');

export interface RepositoryDisconnectSteps {
  run(): Promise<void>;
}
