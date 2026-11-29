import { IndexedDbPipelinePersistence } from './database';
import type { PipelinePersistence } from './persistenceTypes';

export const pipelinePersistence: PipelinePersistence =
  new IndexedDbPipelinePersistence();
