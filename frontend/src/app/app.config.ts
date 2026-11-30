import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TitleStrategy, provideRouter, withComponentInputBinding } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { provideTranslateHttpLoader } from '@ngx-translate/http-loader';
import { MAT_ICON_DEFAULT_OPTIONS } from '@angular/material/icon';
import {
  AutoRefreshTokenService,
  INCLUDE_BEARER_TOKEN_INTERCEPTOR_CONFIG,
  IncludeBearerTokenCondition,
  UserActivityService,
  createInterceptorCondition,
  includeBearerTokenInterceptor,
  provideKeycloak,
  withAutoRefreshToken,
} from 'keycloak-angular';
import { routes } from './app.routes';
import { AppConfig } from './core/config/app-config';
import { errorInterceptor } from './core/http/error.interceptor';
import { DEFAULT_LANGUAGE } from './core/i18n/language';
import { LanguageService } from './core/i18n/language.service';
import { TranslatedTitleStrategy } from './core/i18n/translated-title.strategy';
import { TranslatedPaginatorIntl } from './core/i18n/translated-paginator-intl';
import { provideApi as provideAccountApi } from './api/account';
import { provideApi as provideOnboardingApi } from './api/onboarding';
import { MatPaginatorIntl } from '@angular/material/paginator';
import { provideApi as provideKycApi } from './api/kyc';
import { provideApi as provideDocumentApi } from './api/document';

// Only send the access token to our own API, never to other domains.
const apiCondition = createInterceptorCondition<IncludeBearerTokenCondition>({
  urlPattern: /^\/api\//,
});

export function createAppConfig(config: AppConfig): ApplicationConfig {
  return {
    providers: [
      provideBrowserGlobalErrorListeners(),
      provideKeycloak({
        config: config.keycloak,
        initOptions: {
          onLoad: 'login-required',
          pkceMethod: 'S256',
          checkLoginIframe: false, // needs third-party cookies, blocked by browsers
        },
        features: [
          withAutoRefreshToken({
            onInactivityTimeout: 'logout',
            sessionTimeout: 15 * 60 * 1000,
            logoutOptions: { redirectUri: window.location.origin + '/' },
          }),
        ],
        providers: [AutoRefreshTokenService, UserActivityService],
      }),
      { provide: INCLUDE_BEARER_TOKEN_INTERCEPTOR_CONFIG, useValue: [apiCondition] },
      provideHttpClient(withInterceptors([includeBearerTokenInterceptor, errorInterceptor])),
      // Relative URLs (/api/...): same origin as the app, proxied to the gateway.
      provideOnboardingApi(''),
      provideAccountApi(''),
      provideRouter(routes, withComponentInputBinding()),
      { provide: TitleStrategy, useClass: TranslatedTitleStrategy },
      provideTranslateService({
        loader: provideTranslateHttpLoader({ prefix: '/i18n/', suffix: '.json' }),
        fallbackLang: DEFAULT_LANGUAGE,
      }),
      // Load the translations before the first render.
      provideAppInitializer(() => inject(LanguageService).init()),
      // index.html loads Material Symbols, not the legacy Material Icons font.
      { provide: MAT_ICON_DEFAULT_OPTIONS, useValue: { fontSet: 'material-symbols-outlined' } },
      { provide: MatPaginatorIntl, useClass: TranslatedPaginatorIntl },
      provideKycApi(''),
      provideDocumentApi(''),
    ],
  };
}
