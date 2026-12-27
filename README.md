# Pywui Hub

Plugins, apps and templates for [pywui](https://github.com/pywui/pywui), which makes native apps in Python with a web page. Made with [VeinJs](https://veinjs.vercel.app).

- **Plugins** live on PyPI. The site reads their page there: versions, systems, README, downloads. It knows those that pywui brings, finds new ones named `pywui-…` every day, and takes a name at `/add`.
- **Apps and templates** are added by people with an account, and show once a reviewer has looked at them.
- `GET /api/plugins` has the whole list as JSON.

## Run it

```sh
cd web
cp .env.example .env
vein dev
```

`vein test` runs the tests. `ADMIN_EMAIL` and `ADMIN_PASSWORD` make the first reviewer, whose apps show at once and who decides about others at `/review`.

## Put it online

Set `DATABASE_URL` (Postgres), `SITE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `CRON_SECRET`, and `MAIL_KEY` with `MAIL_FROM` for e-mails. In the GitHub repository, set the variable `SITE_URL` and the secret `CRON_SECRET` for the daily search.
