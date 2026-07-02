# Custom Tesseract OCR engine = base chanmo/tesseract image + two fixes baked in:
#   1) app.py that honours the `lang` form field (the stock image hardcodes
#      `-l eng+chi_sim` and ignores `lang`, so Ukrainian is never used).
#   2) the Ukrainian language model (ukr.traineddata), which the base image
#      does not ship.
# Both fixes previously lived only in the running container (docker cp) and were
# lost on every `docker compose down`. Baking them here makes them permanent.
FROM chanmo/tesseract:latest

# Patched Flask server: reads ?lang, adds /health.
COPY app.py /app/app.py

# Ukrainian traineddata. Put it in BOTH tessdata locations so tesseract finds
# it no matter how it resolves the dir: the system TESSDATA_PREFIX
# (/usr/share/tesseract-ocr/4.00/tessdata, set in docker-compose) AND the app's
# local /app/tessdata.
COPY ukr.traineddata /usr/share/tesseract-ocr/4.00/tessdata/ukr.traineddata
COPY ukr.traineddata /app/tessdata/ukr.traineddata
