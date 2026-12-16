import { isAxiosError } from 'axios';

// The backend returns errors as `{ error: string }`; use that message when present.
export const getApiErrorMessage = (err: unknown, fallback: string): string =>
  (isAxiosError<{ error?: string }>(err) && err.response?.data?.error) || fallback;
