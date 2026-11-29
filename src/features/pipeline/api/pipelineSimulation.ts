import { INITIAL_DEALS } from '../data/initialDeals';
import { FakePipelineApi } from './fakePipelineApi';
import { TeammateSimulator } from './teammateSimulator';
import { pipelinePersistence } from '../persistence/pipelineRepository';

export const fakePipelineApi = new FakePipelineApi(INITIAL_DEALS, undefined, {
  persistence: pipelinePersistence,
});
export const pipelineSimulator = new TeammateSimulator(fakePipelineApi);
