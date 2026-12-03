/** Another server has this name. */
export class McpServerNameTakenError extends Error {
  constructor() {
    super('A server with this name is already registered.');
    this.name = 'McpServerNameTakenError';
  }
}

export class McpServerNotFoundError extends Error {
  constructor() {
    super('The server does not exist.');
    this.name = 'McpServerNotFoundError';
  }
}

export class McpServerLimitReachedError extends Error {
  constructor(readonly max: number) {
    super(`At most ${max} servers can be registered. Remove one first.`);
    this.name = 'McpServerLimitReachedError';
  }
}

/** No project has this id (also for an id that is not a UUID). */
export class ProjectNotFoundError extends Error {
  constructor() {
    super('The project does not exist.');
    this.name = 'ProjectNotFoundError';
  }
}

/** A chosen id names no registered server; `ids` are the ones that do not. */
export class McpServersUnknownError extends Error {
  constructor(readonly ids: readonly string[]) {
    super('Some of the chosen servers are not registered.');
    this.name = 'McpServersUnknownError';
  }
}

/** More servers are chosen for a project than the registry can hold. */
export class TooManyServersChosenError extends Error {
  constructor(readonly max: number) {
    super(`At most ${max} servers can be switched on.`);
    this.name = 'TooManyServersChosenError';
  }
}
