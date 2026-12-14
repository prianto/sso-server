# sso-server

A small SSO-like login server for FMS. It reads the same MariaDB/MySQL database as the app (read-only) and signs users in with email and password.

It is not a standard OAuth 2.0 / OpenID Connect provider.

## Requirements

- Node.js 20.6 or later
- MariaDB or MySQL, containing the FMS database, with passwords stored as bcrypt hashes

## Setup

    npm install
    copy .env.example .env      # Linux/macOS: cp .env.example .env
    npm start

## Configuration (`.env`)

    PORT=5500
    DB_HOST=localhost
    DB_PORT=3306
    DB_USER=vtfms
    DB_PASSWORD=vtfms
    DB_NAME=vtfms
    CLIENT_ID=fms
    CLIENT_SECRET=your-random-secret
    REDIRECT_URI=http://localhost:3123/sso-callback

Generate a secret with:

    node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

## App configuration

The app's `.env`:

    NUXT_SSO_URL=http://localhost:5500
    NUXT_SSO_CLIENT_ID=fms
    NUXT_SSO_CLIENT_SECRET=your-random-secret
    NUXT_SSO_REDIRECT_URI=http://localhost:3123/sso-callback

- The client ID, secret and redirect URI must match on both sides.
- Declare `ssoUrl`, `ssoClientId`, `ssoClientSecret` and `ssoRedirectUri` in `runtimeConfig` (not in `public`).
- The auth middleware must allow `/sso-callback` without login.

## Re/Start

    pm2 start ecosystem.config.cjs
    pm2 restart ecosystem.config.cjs --update-env
    pm2 restart sso --update-env

## Flow

1. The app's `/api/auth/sso/start` sets a `state` cookie and redirects to `/authorize`.
2. The user signs in.
3. The server redirects to `REDIRECT_URI` with `code` and `state`.
4. The app server sends the code and client secret to `/token` and receives the user.

**Cancel** returns to `/login` on the same host as `REDIRECT_URI`.

## Endpoints

| Method | Path         | Purpose                                                               |
| ------ | ------------ | --------------------------------------------------------------------- |
| GET    | `/authorize` | Login page. Query: `client_id`, `redirect_uri`, `state`               |
| POST   | `/authorize` | Check credentials, redirect with a code                               |
| POST   | `/token`     | Form-encoded `client_id`, `client_secret`, `code`. Returns `{ user }` |
| GET    | `/style.css` | Stylesheet                                                            |

Codes expire after 60 seconds and work only once.

## Files

    server.js           server
    public/login.html   login page
    public/style.css    page style
    .env.example        configuration template

Restart the server after changing any of these or `.env`.

## Troubleshooting

| Problem                       | Check                                                |
| ----------------------------- | ---------------------------------------------------- |
| `Missing env ...`             | `.env` exists and has every value                    |
| `Access denied for user ...`  | `DB_USER`, `DB_PASSWORD` and their MariaDB grants    |
| `Invalid SSO request`         | `CLIENT_ID` and `REDIRECT_URI` match the app exactly |
| `Invalid email or password`   | The user's password is a non-empty bcrypt hash       |
| `SSO login failed` in the app | Both secrets match, and `NUXT_SSO_URL` is reachable  |

## Limitations

- Codes are kept in memory: run one instance only.
- No SSO session or single logout: users enter credentials each time.
- Before production: use HTTPS and rate-limit `POST /authorize`.
- The app's login cookie (`fms_user`) can be forged in the browser. The app needs a server-side session and API checks.
