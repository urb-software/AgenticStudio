import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testConfig, WITHOUT_QUEUE_WORKERS } from '../../../__tests__/test-config.js';
import { createApp } from '../../../app.js';
import { createOpenApiDocument } from '../openapi.js';

describe('OpenAPI document', () => {
  let app: INestApplication;

  beforeAll(async () => {
    // Offline: the database client connects lazily and the app never listens.
    app = await createApp(testConfig(), WITHOUT_QUEUE_WORKERS);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('is OpenAPI 3.1', () => {
    expect(createOpenApiDocument(app).openapi).toBe('3.1.0');
  });

  it('documents GET /api/health with its Zod-derived response schema (nestjs-zod suffixes response schemas with _Output)', () => {
    const document = createOpenApiDocument(app);

    const operation = document.paths['/api/health']?.get;
    expect(operation?.operationId).toBe('getHealth');
    expect(operation?.responses['200']).toMatchObject({
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/HealthResponse_Output' } },
      },
    });
    expect(document.components?.schemas?.HealthResponse_Output).toEqual({
      type: 'object',
      properties: { status: { type: 'string', const: 'ok' } },
      required: ['status'],
      additionalProperties: false,
    });
  });

  it('documents the auth endpoints with their Zod-derived schemas', () => {
    const document = createOpenApiDocument(app);

    const login = document.paths['/api/auth/login']?.post;
    expect(login?.operationId).toBe('login');
    expect(login?.requestBody).toMatchObject({
      content: { 'application/json': { schema: { $ref: '#/components/schemas/LoginRequest' } } },
    });
    expect(document.components?.schemas?.LoginRequest).toMatchObject({
      type: 'object',
      properties: { password: { type: 'string', minLength: 1, maxLength: 1024 } },
      required: ['password'],
    });
    expect(login?.responses['200']).toMatchObject({
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/SessionResponse_Output' } },
      },
    });
    expect(document.components?.schemas?.SessionResponse_Output).toMatchObject({
      properties: { authenticated: { type: 'boolean', const: true } },
      required: ['authenticated'],
    });

    expect(document.paths['/api/auth/session']?.get?.operationId).toBe('getSession');
    const logout = document.paths['/api/auth/logout']?.post;
    expect(logout?.operationId).toBe('logout');
    expect(logout?.responses).toHaveProperty('204');
  });

  it('documents the project endpoints with their Zod-derived schemas', () => {
    const document = createOpenApiDocument(app);

    const create = document.paths['/api/projects']?.post;
    expect(create?.operationId).toBe('createProject');
    expect(create?.requestBody).toMatchObject({
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/CreateProjectRequest' } },
      },
    });
    expect(document.components?.schemas?.CreateProjectRequest).toMatchObject({
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 100 },
        kind: { type: 'string', enum: ['code', 'definitions'] },
      },
      required: ['name'],
    });
    expect(create?.responses['201']).toMatchObject({
      content: { 'application/json': { schema: { $ref: '#/components/schemas/Project_Output' } } },
    });
    expect(document.components?.schemas?.Project_Output).toMatchObject({
      type: 'object',
      properties: {
        id: { type: 'string', format: 'uuid' },
        name: { type: 'string' },
        mergeMethod: { type: 'string', enum: ['squash', 'merge_commit'] },
        kind: { type: 'string', enum: ['code', 'definitions'] },
        createdAt: { type: 'string', format: 'date-time' },
      },
      required: [
        'id',
        'name',
        'mergeMethod',
        'kind',
        'defaultAgent',
        'defaultWorkflow',
        'createdAt',
      ],
    });

    const list = document.paths['/api/projects']?.get;
    expect(list?.operationId).toBe('listProjects');
    expect(list?.responses['200']).toMatchObject({
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/ProjectList_Output' } },
      },
    });
    expect(document.components?.schemas?.ProjectList_Output).toMatchObject({
      properties: {
        items: { type: 'array', items: { $ref: '#/components/schemas/Project_Output' } },
      },
      required: ['items'],
    });
  });

  it('documents the definitions Repository route and the refusals of a definitions Project', () => {
    const document = createOpenApiDocument(app);
    const problem = {
      content: {
        'application/problem+json': { schema: { $ref: '#/components/schemas/ProblemDetails' } },
      },
    };

    const read = document.paths['/api/agents/definitions-repository']?.get;
    expect(read?.operationId).toBe('getDefinitionsRepository');
    expect(read?.responses['200']).toMatchObject({
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/DefinitionsRepository_Output' },
        },
      },
    });
    expect(document.paths['/api/projects']?.post?.responses['409']).toMatchObject(problem);
    for (const [path, method] of [
      ['/api/projects/{id}/runs', 'post'],
      ['/api/projects/{id}/environment-file', 'put'],
      ['/api/projects/{id}/preview/settings', 'put'],
      ['/api/projects/{id}/preview/builds', 'post'],
    ] as const) {
      expect(document.paths[path]?.[method]?.responses['409']).toMatchObject(problem);
    }
  });

  it('documents the agent files routes, with their refusals', () => {
    const document = createOpenApiDocument(app);
    const problem = {
      content: {
        'application/problem+json': { schema: { $ref: '#/components/schemas/ProblemDetails' } },
      },
    };

    const tree = document.paths['/api/agents/definitions-repository/files']?.get;
    expect(tree?.operationId).toBe('listAgentFiles');
    expect(tree?.responses['200']).toMatchObject({
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/AgentFiles_Output' } },
      },
    });
    const content = document.paths['/api/agents/definitions-repository/files/content']?.get;
    expect(content?.operationId).toBe('getAgentFile');
    expect(content?.parameters?.map((parameter) => 'name' in parameter && parameter.name)).toEqual(
      expect.arrayContaining(['path', 'commit']),
    );
    for (const status of ['400', '404', '503']) {
      expect(content?.responses[status]).toMatchObject(problem);
    }
  });

  it('documents the Draft routes, which all answer the Draft, with their refusals', () => {
    const document = createOpenApiDocument(app);
    const problem = {
      content: {
        'application/problem+json': { schema: { $ref: '#/components/schemas/ProblemDetails' } },
      },
    };
    const draft = {
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/AgentDraft_Output' } },
      },
    };
    const base = '/api/agents/definitions-repository/draft';

    for (const [path, method, operationId] of [
      [base, 'get', 'getAgentDraft'],
      [base, 'delete', 'discardAgentDraft'],
      [`${base}/files`, 'put', 'saveAgentDraftFile'],
      [`${base}/files`, 'delete', 'deleteAgentDraftFile'],
      [`${base}/files/move`, 'post', 'moveAgentDraftFile'],
      [`${base}/files/revert`, 'post', 'revertAgentDraftFile'],
    ] as const) {
      const operation = document.paths[path]?.[method];
      expect(operation?.operationId).toBe(operationId);
      expect(operation?.responses['200']).toMatchObject(draft);
    }
    for (const status of ['400', '404', '409', '422', '503']) {
      expect(document.paths[`${base}/files/move`]?.post?.responses[status]).toMatchObject(problem);
    }
    expect(document.paths[base]?.delete?.responses['409']).toMatchObject(problem);
    for (const status of ['400', '409', '413', '422', '503']) {
      expect(document.paths[`${base}/files`]?.put?.responses[status]).toMatchObject(problem);
    }
    const content = document.paths[`${base}/files/content`]?.get;
    expect(content?.operationId).toBe('getAgentDraftFile');
    expect(content?.responses['200']).toMatchObject({
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/AgentFile_Output' } },
      },
    });
    for (const status of ['400', '404', '503']) {
      expect(content?.responses[status]).toMatchObject(problem);
    }
    expect(document.components?.schemas?.AgentDraft_Output).toMatchObject({
      required: expect.arrayContaining([
        'baseCommit',
        'currentCommit',
        'version',
        'files',
        'problems',
        'movedUpstream',
      ]),
    });
  });

  it('documents the publish route with its request, its commit answer and every refusal', () => {
    const document = createOpenApiDocument(app);
    const problem = {
      content: {
        'application/problem+json': { schema: { $ref: '#/components/schemas/ProblemDetails' } },
      },
    };

    const publish = document.paths['/api/agents/definitions-repository/draft/publish']?.post;

    expect(publish?.operationId).toBe('publishAgentDraft');
    expect(publish?.responses['200']).toMatchObject({
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/PublishAgentDraftResult_Output' },
        },
      },
    });
    for (const status of ['400', '409', '422', '502', '503']) {
      expect(publish?.responses[status]).toMatchObject(problem);
    }
    expect(document.components?.schemas?.PublishAgentDraftRequest).toMatchObject({
      required: ['message', 'baseCommit', 'version'],
      additionalProperties: false,
    });
    // The request names no author, committer or identity: those are Studio's settings.
    expect(
      Object.keys(
        (document.components?.schemas?.PublishAgentDraftRequest as { properties: object })
          .properties,
      ).sort(),
    ).toEqual(['baseCommit', 'message', 'version']);
  });

  it('documents the project detail and repository endpoints', () => {
    const document = createOpenApiDocument(app);
    const ref = (name: string) => ({
      content: { 'application/json': { schema: { $ref: `#/components/schemas/${name}` } } },
    });
    const problem = {
      content: {
        'application/problem+json': { schema: { $ref: '#/components/schemas/ProblemDetails' } },
      },
    };

    const detail = document.paths['/api/projects/{id}']?.get;
    expect(detail?.operationId).toBe('getProject');
    expect(detail?.responses['200']).toMatchObject(ref('ProjectDetail_Output'));
    expect(detail?.responses['404']).toMatchObject(problem);
    expect(document.components?.schemas?.ProjectDetail_Output).toMatchObject({
      properties: {
        repository: {
          anyOf: [{ $ref: '#/components/schemas/RepositorySummary_Output' }, { type: 'null' }],
        },
      },
      required: [
        'id',
        'name',
        'mergeMethod',
        'kind',
        'defaultAgent',
        'defaultWorkflow',
        'createdAt',
        'repository',
      ],
    });

    const read = document.paths['/api/projects/{id}/repository']?.get;
    expect(read?.operationId).toBe('getRepository');
    expect(read?.responses['200']).toMatchObject(ref('Repository_Output'));

    const connect = document.paths['/api/projects/{id}/repository']?.post;
    expect(connect?.operationId).toBe('connectRepository');
    expect(connect?.requestBody).toMatchObject(ref('ConnectRepositoryRequest'));
    expect(connect?.responses['201']).toMatchObject(ref('Repository_Output'));
    for (const status of ['404', '409', '422', '501']) {
      expect(connect?.responses[status]).toMatchObject(problem);
    }

    const fetch = document.paths['/api/projects/{id}/repository/fetch']?.post;
    expect(fetch?.operationId).toBe('fetchRepository');
    expect(fetch?.requestBody).toBeUndefined();
    expect(fetch?.responses['202']).toMatchObject(ref('Repository_Output'));
    for (const status of ['404', '409', '501', '503']) {
      expect(fetch?.responses[status]).toMatchObject(problem);
    }

    const verify = document.paths['/api/projects/{id}/repository/verify']?.post;
    expect(verify?.operationId).toBe('verifyRepository');
    expect(verify?.requestBody).toMatchObject(ref('VerifyRepositoryRequest'));
    expect(verify?.responses['202']).toMatchObject(ref('Repository_Output'));
    for (const status of ['404', '409', '422', '501', '503']) {
      expect(verify?.responses[status]).toMatchObject(problem);
    }

    const disconnect = document.paths['/api/projects/{id}/repository']?.delete;
    expect(disconnect?.operationId).toBe('disconnectRepository');
    expect(disconnect?.requestBody).toBeUndefined();
    expect(disconnect?.responses['204']).toBeDefined();
    expect(disconnect?.responses['204']).not.toHaveProperty('content');
    expect(disconnect?.responses['202']).toMatchObject(ref('Repository_Output'));
    for (const status of ['404', '501']) {
      expect(disconnect?.responses[status]).toMatchObject(problem);
    }
    // Disconnect wins over a running operation: there is no 409.
    expect(disconnect?.responses['409']).toBeUndefined();

    const schemas = document.components?.schemas ?? {};
    expect(schemas.RepositoryState_Output).toMatchObject({
      enum: [
        'awaiting_key',
        'awaiting_host_key',
        'connecting',
        'ready',
        'fetching',
        'failed',
        'disconnecting',
      ],
    });
    expect(schemas.RepositoryFailureCode_Output).toMatchObject({
      enum: [
        'auth_failed',
        'host_unreachable',
        'host_key_mismatch',
        'repository_not_found',
        'branch_not_found',
        'timeout',
        'size_limit',
        'remote_not_allowed',
        'redirect_refused',
        'interrupted',
        'unknown',
      ],
    });
    // Closed objects: no field beyond the contract can carry key material.
    for (const name of [
      'Repository_Output',
      'RepositorySummary_Output',
      'RepositoryFailure_Output',
    ]) {
      expect(schemas[name]).toMatchObject({ additionalProperties: false });
    }
    // Closed request bodies: an unknown field is refused, not silently dropped.
    for (const name of [
      'CreateProjectRequest',
      'ConnectRepositoryRequest',
      'VerifyRepositoryRequest',
    ]) {
      expect(schemas[name]).toMatchObject({ additionalProperties: false });
    }
    expect(Object.keys((schemas.Repository_Output as { properties: object }).properties)).toEqual([
      'state',
      'url',
      'integrationBranch',
      'hasClone',
      'headSha',
      'lastFetchedAt',
      'failure',
      'publicKey',
      'hostKeyFingerprint',
    ]);
    expect(schemas.Repository_Output).toMatchObject({
      required: ['state', 'url', 'integrationBranch', 'hasClone'],
    });
    expect(schemas.ConnectRepositoryRequest).toMatchObject({
      properties: {
        url: { type: 'string', minLength: 1, maxLength: 2048 },
        integrationBranch: {
          type: 'string',
          minLength: 1,
          maxLength: 255,
          pattern: expect.any(String),
        },
      },
      required: ['url', 'integrationBranch'],
    });
    // Optional: `{}` verifies the Deploy key; the fingerprint confirms a host key.
    expect(schemas.VerifyRepositoryRequest).toMatchObject({
      properties: { acceptHostKeyFingerprint: { type: 'string', minLength: 1, maxLength: 100 } },
    });
    expect(schemas.VerifyRepositoryRequest).not.toHaveProperty('required');
  });

  it('documents the problem+json schema as the error response of every operation', () => {
    const document = createOpenApiDocument(app);

    expect(document.paths['/api/health']?.get?.responses.default).toMatchObject({
      content: {
        'application/problem+json': { schema: { $ref: '#/components/schemas/ProblemDetails' } },
      },
    });
    expect(document.components?.schemas?.ProblemDetails).toMatchObject({
      type: 'object',
      properties: {
        type: { type: 'string' },
        title: { type: 'string' },
        status: { type: 'integer' },
        detail: { type: 'string' },
        correlationId: { type: 'string' },
        errors: {
          type: 'array',
          items: {
            type: 'object',
            properties: { path: { type: 'string' }, message: { type: 'string' } },
            required: ['path', 'message'],
          },
        },
      },
      required: ['type', 'title', 'status', 'detail', 'correlationId'],
    });
  });

  it('documents the operator run endpoints', () => {
    const document = createOpenApiDocument(app);

    const start = document.paths['/api/projects/{id}/runs']?.post;
    expect(start?.operationId).toBe('startRun');
    expect(start?.requestBody).toMatchObject({
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/StartRunRequest' } },
      },
    });
    expect(Object.keys(start?.responses ?? {})).toEqual(
      expect.arrayContaining(['201', '404', '409', '422']),
    );
    expect(start?.responses['201']).toMatchObject({
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/StartRunResponse_Output' } },
      },
    });
    expect(document.components?.schemas?.StartRunResponse_Output).toMatchObject({
      properties: { id: { type: 'string' } },
      required: ['id'],
    });
    expect(document.components?.schemas?.StartRunRequest).toMatchObject({
      properties: {
        task: { type: 'string', minLength: 1, maxLength: 20_000 },
        agent: { type: 'string', minLength: 1, maxLength: 64 },
        workflow: { type: 'string', minLength: 1, maxLength: 64 },
        provider: { type: 'string', enum: ['claude_code', 'codex'] },
      },
      required: ['task'],
      additionalProperties: false,
    });
    expect(document.paths['/api/projects/{id}/runs']?.get?.operationId).toBe('listProjectRuns');
    expect(document.paths['/api/runs']?.get?.operationId).toBe('listRuns');
    expect(document.paths['/api/runs/{runId}']?.get?.operationId).toBe('getRun');
    expect(document.components?.schemas?.Run_Output).toMatchObject({
      required: [
        'id',
        'projectId',
        'provider',
        'agent',
        'workflowName',
        'reviewNotPassed',
        'task',
        'state',
        'startCommit',
        'createdAt',
        'environmentFileSupplied',
        // The limits in force are always shown.
        'limits',
        // The Run step totals and how many Follow-ups it had.
        'steps',
        'followUps',
        // The Token usage of the Run steps added up, or null: not recorded.
        'usage',
      ],
    });
  });

  it('documents POST /api/runs/{runId}/follow-up: 202 without a body, 404, 409, 422', () => {
    const document = createOpenApiDocument(app);

    const followUp = document.paths['/api/runs/{runId}/follow-up']?.post;
    expect(followUp?.operationId).toBe('followUpRun');
    expect(followUp?.requestBody).toMatchObject({
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/FollowUpRunRequest' } },
      },
    });
    expect(Object.keys(followUp?.responses ?? {})).toEqual(
      expect.arrayContaining(['202', '404', '409', '422']),
    );
    expect(document.components?.schemas?.FollowUpRunRequest).toMatchObject({
      // The text may be empty when the open findings go along (the handler decides).
      properties: {
        text: { type: 'string', maxLength: 10_000 },
        includeOpenFindings: { type: 'boolean' },
      },
      required: ['text'],
      additionalProperties: false,
    });
    expect(followUp?.responses['202']).not.toHaveProperty('content');
  });

  it('documents POST /api/runs/{runId}/answer: 202 without a body, 404, 409, 422', () => {
    const document = createOpenApiDocument(app);

    const answer = document.paths['/api/runs/{runId}/answer']?.post;
    expect(answer?.operationId).toBe('answerRun');
    expect(answer?.requestBody).toMatchObject({
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/AnswerRunRequest' } },
      },
    });
    expect(Object.keys(answer?.responses ?? {})).toEqual(
      expect.arrayContaining(['202', '404', '409', '422']),
    );
    expect(document.components?.schemas?.AnswerRunRequest).toMatchObject({
      properties: { text: { type: 'string', minLength: 1, maxLength: 10_000 } },
      required: ['text'],
      additionalProperties: false,
    });
    expect(answer?.responses['202']).not.toHaveProperty('content');
    // Internal: the session reference is never part of the operator API.
    expect(JSON.stringify(document)).not.toMatch(/sessionRef/);
  });

  it('documents the Checkpoint routes: both answer the Run, with 404, 409 and 422, and the comment is bounded', () => {
    const document = createOpenApiDocument(app);

    const proceed = document.paths['/api/runs/{runId}/checkpoint/continue']?.post;
    const stop = document.paths['/api/runs/{runId}/checkpoint/stop']?.post;
    expect(proceed?.operationId).toBe('continueRunFromCheckpoint');
    expect(stop?.operationId).toBe('stopRunAtCheckpoint');
    for (const route of [proceed, stop]) {
      expect(Object.keys(route?.responses ?? {})).toEqual(
        expect.arrayContaining(['202', '404', '409', '422']),
      );
      expect(route?.responses['202']).toMatchObject({
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Run_Output' } } },
      });
    }
    expect(document.components?.schemas?.ContinueFromCheckpointRequest).toMatchObject({
      properties: { comment: { type: 'string', maxLength: 4000 } },
      additionalProperties: false,
    });
    expect(document.components?.schemas?.RunWaiting_Output).toMatchObject({
      properties: { reason: { enum: ['question', 'checkpoint'] } },
      required: ['reason'],
    });
  });

  it("documents a project's Environment file endpoints, none returning the content", () => {
    const document = createOpenApiDocument(app);

    const path = document.paths['/api/projects/{id}/environment-file'];
    expect(path?.get?.operationId).toBe('getEnvironmentFile');
    expect(path?.put?.operationId).toBe('setEnvironmentFile');
    expect(path?.delete?.operationId).toBe('removeEnvironmentFile');
    expect(Object.keys(path?.put?.responses ?? {})).toEqual(
      expect.arrayContaining(['200', '404', '422']),
    );
    expect(Object.keys(path?.delete?.responses ?? {})).toEqual(
      expect.arrayContaining(['204', '404']),
    );
    expect(document.components?.schemas?.EnvironmentFileInfo_Output).toMatchObject({
      required: ['path', 'sizeBytes', 'updatedAt'],
    });
    expect(
      Object.keys(
        (document.components?.schemas?.EnvironmentFileInfo_Output as { properties: object })
          .properties,
      ),
    ).toEqual(['path', 'sizeBytes', 'updatedAt']);
    expect(document.components?.schemas?.SetEnvironmentFileRequest).toMatchObject({
      required: ['path', 'content'],
      additionalProperties: false,
    });
  });

  it("documents PUT /api/projects/{id}/merge-method: the project's merge method, 200 or 404", () => {
    const document = createOpenApiDocument(app);

    const put = document.paths['/api/projects/{id}/merge-method']?.put;
    expect(put?.operationId).toBe('setMergeMethod');
    expect(Object.keys(put?.responses ?? {})).toEqual(expect.arrayContaining(['200', '404']));
    expect(document.components?.schemas?.SetMergeMethodRequest).toMatchObject({
      properties: { mergeMethod: { enum: ['squash', 'merge_commit'] } },
      required: ['mergeMethod'],
      additionalProperties: false,
    });
    expect(document.components?.schemas?.Project_Output).toMatchObject({
      properties: { mergeMethod: { enum: ['squash', 'merge_commit'] } },
    });
  });

  it('documents POST /api/runs/{runId}/cancel: 202 with the outcome, 404, 409', () => {
    const document = createOpenApiDocument(app);

    const cancel = document.paths['/api/runs/{runId}/cancel']?.post;
    expect(cancel?.operationId).toBe('cancelRun');
    expect(Object.keys(cancel?.responses ?? {})).toEqual(
      expect.arrayContaining(['202', '404', '409']),
    );
    expect(cancel?.responses['202']).toMatchObject({
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/CancelRunResponse_Output' } },
      },
    });
    expect(document.components?.schemas?.CancelRunResponse_Output).toMatchObject({
      properties: { outcome: { type: 'string', enum: ['cancelled', 'cancel_requested'] } },
      required: ['outcome'],
    });
  });

  it('documents GET /api/providers with each provider and its availability', () => {
    const document = createOpenApiDocument(app);

    const list = document.paths['/api/providers']?.get;
    expect(list?.operationId).toBe('listProviders');
    expect(list?.responses['200']).toMatchObject({
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/ProviderList_Output' } },
      },
    });
    expect(document.components?.schemas?.ProviderAvailability_Output).toMatchObject({
      properties: {
        id: { type: 'string', enum: ['claude_code', 'codex'] },
        name: { type: 'string' },
        available: { type: 'boolean' },
        reason: { type: 'string' },
        models: { type: 'array', items: { type: 'string' } },
      },
      required: ['id', 'name', 'available', 'models'],
    });
  });

  it('leaves the worker routes out, so the browser client never contains them', () => {
    const document = createOpenApiDocument(app);

    expect(Object.keys(document.paths).filter((path) => path.startsWith('/api/worker'))).toEqual(
      [],
    );
  });

  it('is deterministic', () => {
    expect(JSON.stringify(createOpenApiDocument(app))).toBe(
      JSON.stringify(createOpenApiDocument(app)),
    );
  });
});
