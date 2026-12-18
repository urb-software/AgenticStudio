import { Inject, Injectable } from '@nestjs/common';
import type { ApiTokenProjectLookup } from '../../../../platform/auth/api-tokens/api-token-project-lookup.js';
import { PROJECT_DIRECTORY, type ProjectDirectory } from '../../contracts/index.js';

/** Tells platform auth which Projects exist, so an API token can name them. */
@Injectable()
export class ProjectApiTokenLookup implements ApiTokenProjectLookup {
  constructor(@Inject(PROJECT_DIRECTORY) private readonly directory: ProjectDirectory) {}

  namesOf(ids: readonly string[]): Promise<ReadonlyMap<string, string>> {
    return this.directory.projectNames(ids);
  }
}
