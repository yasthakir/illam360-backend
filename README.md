# ILLAM360 backend

Express API with MongoDB Atlas, JWT authentication, Nodemailer, and Excel exports.

## Run locally

```sh
npm ci
```

Copy `.env.example` to `.env`, fill in the required MongoDB and JWT values, then start the API:

```sh
npm start
```

The API listens on `PORT` (5000 locally). `GET /api/health` is the health-check endpoint.

## Deploy to Render

1. Create a new Blueprint from the `yasthakir/illam360-backend` repository, or create a Web Service from that repository.
2. The repository root is the service root. `render.yaml` configures `npm ci`, `npm start`, the Singapore region, and `/api/health`.
3. Set the prompted values for `MONGODB_URI`, `CLIENT_URL`, `ADMIN_PASSWORD`, `SMTP_USER`, `SMTP_PASS`, and `MAIL_FROM`. Render generates `JWT_SECRET`. The blueprint configures the Brevo SMTP relay at `smtp-relay.brevo.com:2525`, which is available on Render Free.
4. Create a Brevo account, verify the sender address, then get the SMTP credentials from **SMTP & API settings > SMTP**. Set the Brevo SMTP username as `SMTP_USER`, its SMTP key as `SMTP_PASS`, and the verified sender as `MAIL_FROM` in Render. Do not use the Gmail App Password or a Brevo API key for SMTP, and never commit these credentials.
5. Set `CLIENT_URL` to `https://www.illam360.com` so emailed review links use the production website. The API also allows requests from `https://illam360.com`.
6. In Vercel, optionally set `VITE_API_URL` to this Render service URL with `/api` appended to override the production default, then redeploy the frontend.

The backend is pinned to Node.js 22.x to avoid Render selecting a newer major runtime. Add the Render service's outbound IP addresses to the MongoDB Atlas network access list; a MongoDB TLS/server-selection error usually means Atlas is blocking the Render service or the `MONGODB_URI` points to the wrong cluster. Keep SMTP and database credentials in Render environment variables; never commit `.env`.
