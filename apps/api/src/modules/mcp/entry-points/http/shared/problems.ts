import { HttpStatus } from '@nestjs/common';
import {
  FieldProblemException,
  ProblemException,
} from '../../../../../platform/http/problem-details.js';

/** Problem `type` URIs of the MCP registry API (RFC 9457); field errors stay `about:blank`. */
export const MCP_PROBLEM_TYPES = {
  serverNotFound: 'urn:agentic-studio:problem:mcp-server-not-found',
  /** 409: the most servers that can be registered are registered. */
  serverLimit: 'urn:agentic-studio:problem:mcp-server-limit',
} as const;

/** 404 for an unknown server id (also for an id that is not a UUID). */
export function serverNotFound(): ProblemException {
  return new ProblemException(HttpStatus.NOT_FOUND, {
    type: MCP_PROBLEM_TYPES.serverNotFound,
    title: 'Server not found',
    detail: 'No MCP server has this id.',
  });
}

export function serverLimitReached(message: string): ProblemException {
  return new ProblemException(HttpStatus.CONFLICT, {
    type: MCP_PROBLEM_TYPES.serverLimit,
    title: 'Too many servers',
    detail: message,
  });
}

/** A refused field of the request: a 400 next to the field. */
export function refusedField(path: 'name' | 'url', message: string): FieldProblemException {
  return new FieldProblemException(HttpStatus.BAD_REQUEST, 'The request is invalid.', [
    { path, message },
  ]);
}

/** A taken name: a 409 next to the field. */
export function nameTaken(message: string): FieldProblemException {
  return new FieldProblemException(HttpStatus.CONFLICT, message, [{ path: 'name', message }]);
}
