import { registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import { bootstrapApplication } from '@angular/platform-browser';
import { createAppConfig } from './app/app.config';
import { App } from './app/app';
import { AppConfig } from './app/core/config/app-config';

registerLocaleData(localeFr);

// Keycloak needs its URL before Angular starts, hence fetch rather than HttpClient.
fetch('/config.json')
  .then((response) => response.json() as Promise<AppConfig>)
  .then((config) => bootstrapApplication(App, createAppConfig(config)))
  .catch((err) => console.error(err));
