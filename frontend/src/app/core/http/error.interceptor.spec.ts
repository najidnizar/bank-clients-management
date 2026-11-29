import { HttpClient, HttpContext, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideTranslateTesting } from '../../../testing/translate-testing';
import { AuthService } from '../auth/auth.service';
import { HANDLED_ERRORS, errorInterceptor } from './error.interceptor';

describe('errorInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  const snackBar = { open: vi.fn() };
  const auth = { login: vi.fn().mockResolvedValue(undefined) };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideTranslateTesting(),
        { provide: MatSnackBar, useValue: snackBar },
        { provide: AuthService, useValue: auth },
      ],
    });
    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    snackBar.open.mockClear();
    auth.login.mockClear();
  });

  function failWith(status: number, url = '/api/v1/customers', context?: HttpContext) {
    const error = vi.fn();
    http.get(url, { context }).subscribe({ error });
    httpMock.expectOne(url).flush(null, { status, statusText: 'Error' });
    return error;
  }

  function shownMessage(): string | undefined {
    return snackBar.open.mock.calls[0]?.[0];
  }

  it('explains a server error and still passes it on to the caller', () => {
    const callerError = failWith(500);

    expect(shownMessage()).toBe('A technical error occurred. Please try again later.');
    expect(callerError).toHaveBeenCalledWith(expect.objectContaining({ status: 500 }));
  });

  it('explains an unavailable service', () => {
    failWith(503);
    expect(shownMessage()).toBe(
      'The service is temporarily unavailable. Please try again in a moment.',
    );
  });

  it('explains a forbidden action', () => {
    failWith(403);
    expect(shownMessage()).toBe('You are not allowed to do this.');
  });

  it('explains that the server cannot be reached', () => {
    http.get('/api/v1/customers').subscribe({ error: () => undefined });
    httpMock.expectOne('/api/v1/customers').error(new ProgressEvent('error'));

    expect(shownMessage()).toBe(
      'The server cannot be reached. Check your connection and try again.',
    );
  });

  it('sends the user back to the login page when the session is no longer valid', () => {
    failWith(401);

    expect(auth.login).toHaveBeenCalled();
    expect(snackBar.open).not.toHaveBeenCalled();
  });

  it('leaves business errors to the screen', () => {
    failWith(409);
    failWith(404);
    expect(snackBar.open).not.toHaveBeenCalled();
  });

  it('stays silent for the statuses the caller handles itself', () => {
    failWith(503, '/api/v1/accounts', new HttpContext().set(HANDLED_ERRORS, [503]));
    failWith(502, '/api/v1/customers/ping', new HttpContext().set(HANDLED_ERRORS, 'all'));
    expect(snackBar.open).not.toHaveBeenCalled();
  });

  it('ignores requests that are not API calls', () => {
    failWith(500, '/i18n/en.json');
    expect(snackBar.open).not.toHaveBeenCalled();
  });
});
