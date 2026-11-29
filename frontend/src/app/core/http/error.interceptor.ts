import { HttpContextToken, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { TranslateService } from '@ngx-translate/core';
import { catchError, throwError } from 'rxjs';
import { AuthService } from '../auth/auth.service';

// Statuses a caller explains itself, so the global message is not shown on top of its own.
export const HANDLED_ERRORS = new HttpContextToken<readonly number[] | 'all'>(() => []);

// Errors the user cannot fix in the screen: shown once here, so that components
// only deal with business errors (400, 404, 409...).
export function isHandledGlobally(error: HttpErrorResponse): boolean {
  return error.status === 0 || error.status === 401 || error.status === 403 || error.status >= 500;
}

export const errorInterceptor: HttpInterceptorFn = (request, next) => {
  // Checked before injecting anything: the translation files are loaded while TranslateService
  // is being created, and injecting it here at that moment would be a circular dependency.
  if (!request.url.startsWith('/api/')) {
    return next(request);
  }
  const snackBar = inject(MatSnackBar);
  const translate = inject(TranslateService);
  const auth = inject(AuthService);

  return next(request).pipe(
    catchError((error: unknown) => {
      if (
        error instanceof HttpErrorResponse &&
        isHandledGlobally(error) &&
        !isHandledByCaller(request.context.get(HANDLED_ERRORS), error.status)
      ) {
        if (error.status === 401) {
          void auth.login();
        } else {
          snackBar.open(
            translate.instant(messageKey(error.status)),
            translate.instant('common.close'),
            { duration: 8000 },
          );
        }
      }
      return throwError(() => error);
    }),
  );
};

function isHandledByCaller(handled: readonly number[] | 'all', status: number): boolean {
  return handled === 'all' || handled.includes(status);
}

function messageKey(status: number): string {
  switch (status) {
    case 0:
      return 'errors.network';
    case 403:
      return 'errors.forbidden';
    case 503:
      return 'errors.unavailable';
    default:
      return 'errors.server';
  }
}
