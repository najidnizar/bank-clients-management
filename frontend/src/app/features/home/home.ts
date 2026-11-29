import { Component, inject } from '@angular/core';
import { HttpContext, httpResource } from '@angular/common/http';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from '../../core/auth/auth.service';
import { HANDLED_ERRORS } from '../../core/http/error.interceptor';

@Component({
  selector: 'app-home',
  imports: [MatCardModule, MatIconModule, TranslatePipe],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class Home {
  protected readonly auth = inject(AuthService);

  // A reachability probe: the card shows the result, so no global error message.
  protected readonly apiStatus = httpResource.text(() => ({
    url: '/api/v1/customers/ping',
    context: new HttpContext().set(HANDLED_ERRORS, 'all'),
  }));
}
