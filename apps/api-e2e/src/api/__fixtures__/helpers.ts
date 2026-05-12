/**
 * Shared helpers for the api-e2e suite. Every spec file imports `login`
 * from here so the seeded demo accounts (owner@a.org / admin@a-child.org
 * / viewer@a-child.org) are the single source of credentials, and so
 * the bearer-token shape stays in one place.
 *
 * This file does NOT touch the database directly — every helper goes
 * through the public HTTP surface so the e2e suite remains a black-box
 * check on the live API the orchestrator stands up.
 */

import axios, {
  type AxiosError,
  type AxiosInstance,
  type AxiosResponse,
} from 'axios';

export interface LoggedIn {
  email: string;
  accessToken: string;
  client: AxiosInstance;
}

export const SEED = {
  ownerA: { email: 'owner@a.org', password: 'pw' },
  adminAChild: { email: 'admin@a-child.org', password: 'pw' },
  viewerAChild: { email: 'viewer@a-child.org', password: 'pw' },
} as const;

/**
 * Log in via POST /auth/login and return an axios instance whose
 * defaults already carry the Bearer header. The instance inherits the
 * baseURL from the global axios.defaults set by test-setup.ts.
 */
export async function login(
  email: string,
  password: string,
): Promise<LoggedIn> {
  const res = await axios.post<{ accessToken: string }>('/auth/login', {
    email,
    password,
  });
  const accessToken = res.data.accessToken;
  const client = axios.create({
    baseURL: axios.defaults.baseURL,
    headers: { Authorization: `Bearer ${accessToken}` },
    // 4xx / 5xx must surface to tests so they can assert on status
    // codes; we manage validateStatus per call when we explicitly want
    // a non-2xx to count as success.
    validateStatus: () => true,
  });
  return { email, accessToken, client };
}

export interface LoggedInWorld {
  owner: LoggedIn;
  admin: LoggedIn;
  viewer: LoggedIn;
}

export async function loginAll(): Promise<LoggedInWorld> {
  const [owner, admin, viewer] = await Promise.all([
    login(SEED.ownerA.email, SEED.ownerA.password),
    login(SEED.adminAChild.email, SEED.adminAChild.password),
    login(SEED.viewerAChild.email, SEED.viewerAChild.password),
  ]);
  return { owner, admin, viewer };
}

/**
 * Best-effort cleanup helper: DELETE a task as Owner. Used by
 * mutation-heavy specs to keep the seeded corpus stable for downstream
 * suites. Swallows 404/403 because the same id may be deleted twice
 * across afterAll callers and we don't want a teardown failure to mask
 * the real assertion failure that triggered it.
 */
export async function deleteTaskQuiet(
  client: AxiosInstance,
  taskId: string,
): Promise<void> {
  try {
    await client.delete(`/tasks/${taskId}`);
  } catch (err) {
    void err; // best-effort
  }
}

/**
 * Helper to assert axios responses carry the structured error envelope
 * we use across the API. Returns the body for further narrow asserts.
 */
export function expectError(
  res: AxiosResponse<unknown>,
  status: number,
  errorCode?: string,
): { error?: string;[k: string]: unknown } {
  expect(res.status).toBe(status);
  const body = res.data as { error?: string };
  if (errorCode) expect(body.error).toBe(errorCode);
  return body as { error?: string;[k: string]: unknown };
}

export function isAxiosError(err: unknown): err is AxiosError {
  return Boolean(err && typeof err === 'object' && 'isAxiosError' in err);
}
