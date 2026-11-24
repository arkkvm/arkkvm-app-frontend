/** Per-page ordering for Cookie/CSRF session responses. */
export interface CsrfRequestContext {
  generation: number;
  token: string | null;
  changesSession: boolean;
  cloud?: boolean;
}

let generation = 0;

export function captureCsrfRequest(token: string | null, changesSession = false, cloud = false): CsrfRequestContext {
  if (changesSession) generation++;
  return { generation, token, changesSession, cloud };
}

export function isCurrentCsrfRequest(context: CsrfRequestContext): boolean {
  return context.generation === generation &&
    (context.changesSession || context.token === (context.cloud ? localStorage.getItem('cloudCsrfToken') : sessionStorage.getItem('csrfToken')));
}

export function updateCsrfToken(token: unknown, context: CsrfRequestContext): void {
  if (typeof token !== 'string' || !token || !isCurrentCsrfRequest(context)) return;
  if (context.cloud) localStorage.setItem('cloudCsrfToken', token);
  else sessionStorage.setItem('csrfToken', token);
  context.token = token;
}
