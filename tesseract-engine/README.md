# tesseract-engine (custom image)

Custom build on top of `chanmo/tesseract:latest` with two fixes baked in so they
survive `docker compose down` / redeploys / fresh machines:

1. **`app.py`** — honours the `lang` form field. The stock image hardcoded
   `tesseract ... -l eng+chi_sim` and ignored `lang`, so Ukrainian was never
   used (Cyrillic came out as Latin garbage). Also adds `/health`.
2. **`ukr.traineddata`** — the Ukrainian language model, missing from the base
   image, copied into `/app/tessdata/` (the dir the Flask server reads).

## Build & run
The `tesseract` service in `../docker-compose.yml` uses `build: ./tesseract-engine`:

```bash
docker compose build tesseract
docker compose up -d
```

`ocr-wrapper` sends `lang=ukr+eng` for Ukrainian cards (Cyrillic + Latin
email/URL/phone). To add another language, drop its `*.traineddata` here, `COPY`
it in the Dockerfile, and add the code to `ALLOWED_LANGS` in `app.py`.

> `ukr.traineddata` (~12 MB) is committed for a self-contained, offline build.
> If you prefer to keep it out of git, replace the `COPY` with
> `ADD https://github.com/tesseract-ocr/tessdata/raw/main/ukr.traineddata /app/tessdata/ukr.traineddata`
> (requires build-time internet), or use Git LFS.
