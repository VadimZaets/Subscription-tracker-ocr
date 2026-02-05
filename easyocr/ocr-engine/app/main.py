import asyncio
from typing import Optional

from fastapi import FastAPI, File, Form, UploadFile, Query
from fastapi.responses import JSONResponse

from .ocr_processor import perform_ocr

app = FastAPI(title="EasyOCR Service", version="1.0.0")

# Maximum number of images in a batch request
MAX_BATCH_SIZE = 10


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
            "ocr_batch": "POST /ocr/batch",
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


@app.post("/ocr/batch")
async def ocr_batch_endpoint(
    files: list[UploadFile] = File(...),
    lang: str = Form(default="en"),
    fail_fast: Optional[bool] = Query(
        default=False,
        description="If true, stop processing on first error"
    ),
):
    """
    Perform OCR on multiple images in a single request.
    Images are processed concurrently for better performance.

    - files: List of image files (max 10)
    - lang: Language code applied to all images
    - fail_fast: Stop on first error if true
    """
    if len(files) > MAX_BATCH_SIZE:
        return JSONResponse(
            status_code=400,
            content={
                "error": f"Batch size exceeds maximum of {MAX_BATCH_SIZE} images",
                "max_batch_size": MAX_BATCH_SIZE,
                "received": len(files),
            }
        )

    if len(files) == 0:
        return JSONResponse(
            status_code=400,
            content={"error": "No files provided"}
        )

    # Read all files first
    image_data = []
    for i, file in enumerate(files):
        try:
            image_bytes = await file.read()
            image_data.append({
                "index": i,
                "filename": file.filename,
                "bytes": image_bytes,
            })
        except Exception as e:
            if fail_fast:
                return JSONResponse(
                    status_code=400,
                    content={
                        "error": f"Failed to read file at index {i}",
                        "detail": str(e),
                    }
                )
            image_data.append({
                "index": i,
                "filename": file.filename,
                "error": f"Failed to read: {str(e)}",
            })

    # Process images concurrently
    async def process_single(item: dict) -> dict:
        if "error" in item:
            return {
                "index": item["index"],
                "filename": item["filename"],
                "success": False,
                "error": item["error"],
            }

        try:
            result = await perform_ocr(item["bytes"], lang)
            return {
                "index": item["index"],
                "filename": item["filename"],
                "success": True,
                "result": result,
            }
        except Exception as e:
            return {
                "index": item["index"],
                "filename": item["filename"],
                "success": False,
                "error": str(e),
            }

    # Run all OCR tasks concurrently
    tasks = [process_single(item) for item in image_data]
    results = await asyncio.gather(*tasks, return_exceptions=not fail_fast)

    # Handle exceptions if fail_fast is True
    if fail_fast:
        for r in results:
            if isinstance(r, Exception):
                return JSONResponse(
                    status_code=500,
                    content={"error": str(r)}
                )

    # Sort results by index to maintain order
    results = sorted(
        [r for r in results if not isinstance(r, Exception)],
        key=lambda x: x["index"]
    )

    successful = sum(1 for r in results if r.get("success"))
    failed = len(results) - successful

    return JSONResponse({
        "batch_size": len(files),
        "successful": successful,
        "failed": failed,
        "results": results,
    })

