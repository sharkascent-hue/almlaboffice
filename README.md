# ALM Lab Office

The private command centre for ALM Lab: weekly board, reports, leads, clients, ad results, money, growth and a 3D office of AI agents.

- The app is plain HTML, CSS and JavaScript in this folder. `shared/` holds the data rules used by both the app and the server.
- `api/hq.js` is the one server endpoint. It runs on Vercel and keeps the data in a private Vercel Blob store.
- Nothing private lives in this repository. The password, the data and the keys are only in Vercel.

Settings in the Vercel project (Environment Variables):

| Name | What it is for |
|---|---|
| `BLOB_READ_WRITE_TOKEN` | Added by Vercel when the Blob store is connected. |
| `HQ_SETUP_CODE` | One-time code for creating the password. Change it and redeploy to reset the password. |
| `HQ_INGEST_TOKEN` | Lets a data sync push ad numbers in (`POST /api/hq?a=ingest`). |
| `ANTHROPIC_API_KEY` | Optional. Without it the agents use Vercel AI Gateway, which needs a card on the Vercel account. |
