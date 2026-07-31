import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import * as Sentry from '@sentry/angular';
import { catchError, throwError, timeout, TimeoutError } from 'rxjs';

const REQUEST_TIMEOUT_MS = 15_000;

function describeError(req: { method: string; urlWithParams: string }, error: HttpErrorResponse | TimeoutError): string {
  if (error instanceof TimeoutError) {
    return `${req.method} ${req.urlWithParams} timed out after ${REQUEST_TIMEOUT_MS}ms`;
  }
  if (error.status === 0) {
    return `${req.method} ${req.urlWithParams} — network error (server unreachable or CORS)`;
  }
  return `${req.method} ${req.urlWithParams} → ${error.status} ${error.statusText}`;
}

/**
 * Centralizes what every service call was doing ad-hoc: a request timeout,
 * consistent logging, and Sentry reporting. Re-throws the original error
 * (or a synthesized one for timeouts) so per-component `error` callbacks —
 * which already render user-facing messages — keep working unchanged.
 */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  return next(req).pipe(
    timeout(REQUEST_TIMEOUT_MS),
    catchError((error: HttpErrorResponse | TimeoutError) => {
      console.error(`[HTTP] ${describeError(req, error)}`);
      Sentry.captureException(error);

      if (error instanceof TimeoutError) {
        return throwError(() => new HttpErrorResponse({
          error:      { error: 'Request timed out' },
          status:     408,
          statusText: 'Request Timeout',
          url:        req.urlWithParams,
        }));
      }
      return throwError(() => error);
    }),
  );
};
