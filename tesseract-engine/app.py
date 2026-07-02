import os
import tempfile
import subprocess as sp
from werkzeug.utils import secure_filename
from flask import Flask, request, send_file

app = Flask(__name__)

# Languages whose traineddata is available in this image (eng + chi_sim ship
# with the base chanmo/tesseract image; ukr is added by the Dockerfile).
# Anything else falls back to a safe default so a bad value can't break OCR.
ALLOWED_LANGS = {"eng", "ukr", "chi_sim", "eng+chi_sim", "eng+ukr", "ukr+eng"}
DEFAULT_LANG = "eng"


@app.route("/")
def index():
    return "Welcome to chanmo/tesseract"


@app.route("/health")
def health():
    return {"status": "ok"}


@app.route("/ocr", methods=["POST"])
def ocr():
    if "file" not in request.files:
        return {"success": False, "message": "file is required."}

    # Respect the language sent by the caller (ocr-wrapper forwards `lang`).
    # The stock image hardcoded "eng+chi_sim" and ignored this, so Ukrainian
    # was never used.
    lang = (request.form.get("lang") or DEFAULT_LANG).strip()
    if lang not in ALLOWED_LANGS:
        lang = DEFAULT_LANG

    file = request.files["file"]
    with tempfile.NamedTemporaryFile() as infile:
        file.save(infile.name)
        res = sp.run(
            ["tesseract", infile.name, "-", "-l", lang],
            capture_output=True,
            check=True,
        )

    return res.stdout
