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
3. Set the prompted values for `MONGODB_URI`, `CLIENT_URL`, `ADMIN_PASSWORD`, `SMTP_USER`, `SMTP_PASS`, and `MAIL_FROM`. Render generates `JWT_SECRET`.
4. Set `CLIENT_URL` to `https://www.illam360.com` so emailed review links use the production website. The API also allows requests from `https://illam360.com`.
5. In Vercel, optionally set `VITE_API_URL` to this Render service URL with `/api` appended to override the production default, then redeploy the frontend.

The backend is pinned to Node.js 22.x to avoid Render selecting a newer major runtime. Add the Render service's outbound IP addresses to the MongoDB Atlas network access list; a MongoDB TLS/server-selection error usually means Atlas is blocking the Render service or the `MONGODB_URI` points to the wrong cluster. Keep SMTP and database credentials in Render environment variables; never commit `.env`.
