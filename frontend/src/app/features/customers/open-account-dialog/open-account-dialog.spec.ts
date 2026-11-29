import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideTranslateTesting } from '../../../../testing/translate-testing';
import { provideApi } from '../../../api/account';
import { HANDLED_ERRORS } from '../../../core/http/error.interceptor';
import { OpenAccountDialog } from './open-account-dialog';

describe('OpenAccountDialog', () => {
  let httpMock: HttpTestingController;
  const dialogRef = { close: vi.fn() };

  async function create() {
    TestBed.configureTestingModule({
      imports: [OpenAccountDialog],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideTranslateTesting(),
        provideApi(''),
        { provide: MAT_DIALOG_DATA, useValue: { customerId: 'customer-1' } },
        { provide: MatDialogRef, useValue: dialogRef },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(OpenAccountDialog);
    await fixture.whenStable();
    return fixture;
  }

  function submit(fixture: { nativeElement: HTMLElement }) {
    fixture.nativeElement.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    return httpMock.expectOne('/api/v1/accounts');
  }

  afterEach(() => {
    httpMock.verify();
    dialogRef.close.mockClear();
  });

  it('opens a current account in euros by default and returns it', async () => {
    const fixture = await create();
    const request = submit(fixture);

    expect(request.request.body).toEqual({
      customerId: 'customer-1',
      accountType: 'CURRENT',
      currencyCode: 'EUR',
    });
    request.flush({ id: 'a1', accountNumber: 'FR7612345' });

    expect(dialogRef.close).toHaveBeenCalledWith({ id: 'a1', accountNumber: 'FR7612345' });
  });

  it('explains in the dialog that the customer service is down', async () => {
    const fixture = await create();
    const request = submit(fixture);

    expect(request.request.context.get(HANDLED_ERRORS)).toEqual([503]);
    request.flush(null, { status: 503, statusText: 'Service Unavailable' });
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('[role=alert]')).not.toBeNull();
    expect(dialogRef.close).not.toHaveBeenCalled();
  });
});
