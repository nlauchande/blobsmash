/** The choices shared by the page, the SQL and the training code. */

export type Task = 'classification' | 'regression';

/** Every random choice starts here, so the same file and settings give the same result. */
export const SEED = 42;
/** The share of rows kept aside to test on. */
export const TEST_SHARE = 0.2;
/** Fewer rows with an answer than this can't be split into something worth testing. */
export const LEAST_ROWS = 30;
export const MOST_CLASSES = 50;
