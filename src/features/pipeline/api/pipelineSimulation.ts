import { INITIAL_DEALS } from '../data/initialDeals';
import { FakePipelineApi } from './fakePipelineApi';
import { TeammateSimulator } from './teammateSimulator';

export const fakePipelineApi = new FakePipelineApi(INITIAL_DEALS);
export const pipelineSimulator = new TeammateSimulator(fakePipelineApi);
