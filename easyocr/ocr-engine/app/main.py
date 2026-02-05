from fastapi import FastAPI, File, Form, UploadFile
from fastapi.responses import JSONResponse

from .ocr_processor import perform_ocr

app = FastAPI(title="EasyOCR Service", version="1.0.0")


@app.get("/health")
async def health():
    """Health check endpoint."""
    return {"status": "healthy", "engine": "EasyOCR"}


@app.get("/")
async def root():
    """API information."""
    return {
        "service": "EasyOCR Service",
        "version": "1.0.0",
        "endpoints": {
            "health": "GET /health",
            "ocr": "POST /ocr",
        },
    }


@app.post("/ocr")
async def ocr_endpoint(
    file: UploadFile = File(...),
    lang: str = Form(default="en"),
):
    """
    Perform OCR on uploaded image.

    - file: Image file (JPEG, PNG)
    - lang: Language code (en, uk, ru, ch, fr, de, es, etc.)
    """
    image_bytes = await file.read()
    result = await perform_ocr(image_bytes, lang)
    return JSONResponse(result)

