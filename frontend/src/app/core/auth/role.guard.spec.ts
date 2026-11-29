import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  Router,
  RouterStateSnapshot,
  UrlTree,
  provideRouter,
} from '@angular/router';
import { AuthService } from './auth.service';
import { roleGuard } from './role.guard';

describe('roleGuard', () => {
  function runGuard(userRoles: string[]) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { hasRole: (role: string) => userRoles.includes(role) } },
      ],
    });
    return TestBed.runInInjectionContext(() =>
      roleGuard('ADVISOR')({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
    );
  }

  it('lets a user with the role in', () => {
    expect(runGuard(['ADVISOR'])).toBe(true);
  });

  it('sends a user without the role back to the customer list', () => {
    const result = runGuard(['COMPLIANCE_OFFICER']);

    expect(result).toBeInstanceOf(UrlTree);
    expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe('/customers');
  });
});
