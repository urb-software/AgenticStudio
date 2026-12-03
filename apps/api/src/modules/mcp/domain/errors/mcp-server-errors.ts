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
