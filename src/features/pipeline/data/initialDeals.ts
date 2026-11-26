import { generateDeals } from './generateDeals';

export const INITIAL_REFERENCE_TIMESTAMP = Date.now();
export const INITIAL_DEALS = generateDeals({
  referenceTimestamp: INITIAL_REFERENCE_TIMESTAMP,
});
