import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryProjectRepository } from '../../../../domain/repositories/__tests__/in-memory-project-repository.js';
import { InMemoryRepositoryConnectionRepository } from '../../../../domain/repositories/__tests__/in-memory-repository-connection-repository.js';
import { GetRepositoryRemoteHandler } from '../handler.js';

const PROJECT = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';

describe('GetRepositoryRemoteHandler', () => {
  let projects: InMemoryProjectRepository;
  let connections: InMemoryRepositoryConnectionRepository;
  let handler: GetRepositoryRemoteHandler;

  beforeEach(() => {
    projects = new InMemoryProjectRepository();
    connections = new InMemoryRepositoryConnectionRepository();
    handler = new GetRepositoryRemoteHandler(projects, connections);
  });

  it('gives the remote of a connected Repository whatever state it is in', async () => {
    projects.addProject(PROJECT, 'Shop');
    await connections.connect({
      projectId: PROJECT,
      url: 'https://github.com/acme/shop.git',
      identity: 'github.com/acme/shop',
      integrationBranch: 'dev',
    });

    expect(await handler.execute({ projectId: PROJECT })).toEqual({
      status: 'found',
      remoteUrl: 'https://github.com/acme/shop.git',
    });
  });

  it('names an unknown project, also for an id that is not a UUID', async () => {
    expect(await handler.execute({ projectId: PROJECT })).toEqual({ status: 'project_not_found' });
    expect(await handler.execute({ projectId: 'nope' })).toEqual({ status: 'project_not_found' });
  });

  it('names a project without a Repository', async () => {
    projects.addProject(PROJECT, 'Shop');

    expect(await handler.execute({ projectId: PROJECT })).toEqual({ status: 'no_repository' });
  });
});
