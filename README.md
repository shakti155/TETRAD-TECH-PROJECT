# TNSDMA Disaster Response Dashboard

A Node.js command centre for prioritizing disaster messages and dispatching SMS and voice calls.

## Features

- Admin dashboard and citizen signup/login
- Fast2SMS bulk SMS dispatch
- OmniDimension voice-call dispatch
- Live location sharing with explicit user consent
- WhatsApp and Gmail automation on a local Chrome session

## Run locally

1. Install Node.js 20 or newer.
2. Copy `.dev.vars.example` to `.dev.vars`.
3. Set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `FLASH2SMS_API_KEY`, and `OMNIDIMENSION_API_KEY`.
4. Run `npm ci` and `npm start`.
5. Open `http://127.0.0.1:8787`.

Run `npm test` for the provider unit tests.

## Environment variables

- `ADMIN_EMAIL`: first-run admin email
- `ADMIN_PASSWORD`: first-run admin password
- `FLASH2SMS_API_KEY`: Fast2SMS authorization key
- `OMNIDIMENSION_API_KEY`: OmniDimension Bearer key

Keep real keys in `.dev.vars` locally or in the hosting provider's secret settings. Never commit `.dev.vars` or `users.json`.

## Deploy

The project includes `render.yaml` for Render deployment. Configure the environment variables in the Render dashboard before starting the service.

WhatsApp and Gmail automation require a local Chrome browser session and are not available in hosted environments.
