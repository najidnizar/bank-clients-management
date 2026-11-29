import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideTranslateTesting } from '../../../../testing/translate-testing';
import { provideApi } from '../../../api/kyc';
import { CustomerKyc } from './customer-kyc';

describe('CustomerKyc', () => {
  let httpMock: HttpTestingController;

  function create(canReview: boolean) {
    TestBed.configureTestingModule({
      imports: [CustomerKyc],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideTranslateTesting(),
        provideApi(''),
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(CustomerKyc);
    fixture.componentRef.setInput('customerId', 'customer-1');
    fixture.componentRef.setInput('canReview', canReview);
    TestBed.tick();
    return fixture;
  }

  function expectCase() {
    return httpMock.expectOne('/api/v1/kyc-cases/customer/customer-1');
  }

  function text(fixture: { nativeElement: HTMLElement }): string {
    return fixture.nativeElement.textContent ?? '';
  }

  function reviewButton(fixture: { nativeElement: HTMLElement }): HTMLButtonElement | null {
    return fixture.nativeElement.querySelector('button.review');
  }

  afterEach(() => httpMock.verify());

  it('shows the KYC case of the customer', async () => {
    const fixture = create(false);
    expectCase().flush({ id: 'k1', status: 'PENDING_REVIEW', riskLevel: 'HIGH', riskScore: 80 });
    await fixture.whenStable();

    expect(text(fixture)).toContain('Pending review');
    expect(text(fixture)).toContain('High');
    expect(reviewButton(fixture)).toBeNull();
  });

  it('explains that the case is not created yet when there is none', async () => {
    const fixture = create(false);
    expectCase().flush(null, { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();

    expect(text(fixture)).toContain('No KYC case yet');
  });

  it('lets a compliance officer change a case that is still open', async () => {
    const fixture = create(true);
    expectCase().flush({ id: 'k1', status: 'IN_PROGRESS' });
    await fixture.whenStable();

    expect(reviewButton(fixture)).not.toBeNull();
  });

  it('offers no change once the case is closed', async () => {
    const fixture = create(true);
    expectCase().flush({ id: 'k1', status: 'APPROVED' });
    await fixture.whenStable();

    expect(reviewButton(fixture)).toBeNull();
  });
});
