# Pywui Hub

Plugins, apps and templates for [pywui](https://github.com/pywui/pywui), which makes native apps in Python with a web page. Made with [VeinJs](https://veinjs.vercel.app).

- **Plugins** live on PyPI. The site reads their page there: versions, systems, README, downloads. It knows those that pywui brings, finds new ones named `pywui-…` every day, and takes a name at `/add`.
- **Apps and templates** are added by people with an account, and show once a reviewer has looked at them.
- **Packages for phones** at `/wheels`, and at `/simple/` for installers: an index of compiled wheels for Android and iPhones, such as `pydantic-core`. See below.
- `GET /api/plugins` has the whole list as JSON.

## Run it

```sh
cd web
cp .env.example .env
vein dev
```

`vein test` runs the tests. `ADMIN_EMAIL` and `ADMIN_PASSWORD` make the first reviewer, whose apps show at once and who decides about others at `/review`.

## Publish a wheel for phones

The files are in [the release `wheels` of pywui](https://github.com/pywui/pywui/releases/tag/wheels). Add one there, and the index has it within a quarter of an hour:

```sh
gh release upload wheels -R pywui/pywui some_package-1.0-cp314-cp314-android_24_arm64_v8a.whl
```

Say in the release's text where it comes from and what its license is. Only `.whl` files for Android and iOS are listed, with the SHA-256 that GitHub gives.

## The pages of plugins

The pages of the plugins that pywui brings are in `web/public/readmes/`. `python3 scripts/readmes.py ../pywui` writes them again, from `scripts/readmes/` and pywui's documentation.

## Put it online

Set `DATABASE_URL` (Postgres), `SITE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `CRON_SECRET`, and `MAIL_KEY` with `MAIL_FROM` for e-mails. In the GitHub repository, set the variable `SITE_URL` and the secret `CRON_SECRET` for the daily search.
