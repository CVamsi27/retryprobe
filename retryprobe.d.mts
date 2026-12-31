export type Scenario = 'ok' | 'auth' | 'bad_request' | 'rate_limit' | 'outage' | 'recovery';
export type Status = 200 | 400 | 401 | 429 | 503;
export type Outcome = boolean | {succeeded: boolean; reported_attempts: number};
export type Operation = (nextStatus: () => Status) => Outcome | PromiseLike<Outcome>;
export type Trace = Record<Scenario, {
  statuses: Status[];
  succeeded: boolean;
  reported_attempts?: number;
}>;

/** Record six scenarios. Call nextStatus once per HTTP send in the test transport. */
export function collect(operation: Operation): Promise<Trace>;
/** Check all six outcomes. The attempt ceiling includes the initial send. */
export function assertBudget(operation: Operation, options: {maxAttempts: number; stopOnExcess?: boolean}): Promise<Trace>;
