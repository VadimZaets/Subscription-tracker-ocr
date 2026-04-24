import asyncio
import io
import time
from concurrent.futures import ThreadPoolExecutor

import easyocr
import numpy as np
from fastapi import HTTPException
from PIL import Image

from .config import LANG_MAP, PRELOADED_LANGUAGES, logger

# Configuration for image preprocessing
MAX_IMAGE_DIMENSION = 2000  # Max width/height before resizing
THREAD_POOL_WORKERS = 2  # Number of OCR worker threads

# Thread pool for running blocking OCR operations
executor = ThreadPoolExecutor(max_workers=THREAD_POOL_WORKERS)

logger.info("Initializing EasyOCR reader...")
reader = easyocr.Reader(
    PRELOADED_LANGUAGES,
    gpu=False,
    verbose=False,
)
logger.info("EasyOCR reader initialized successfully")


def preprocess_image(image: Image.Image) -> tuple[Image.Image, dict]:
    """
    Preprocess image for optimal OCR performance.
    Resizes large images while maintaining aspect ratio.

    :param image: PIL Image object
    :return: Tuple of (processed image, preprocessing metadata)
    """
    original_size = image.size
    width, height = original_size
    was_resized = False

    # Resize if image is too large
    if max(width, height) > MAX_IMAGE_DIMENSION:
        ratio = MAX_IMAGE_DIMENSION / max(width, height)
        new_width = int(width * ratio)
        new_height = int(height * ratio)
        image = image.resize((new_width, new_height), Image.LANCZOS)
        was_resized = True
        logger.info(
            "Resized image from %dx%d to %dx%d",
            width, height, new_width, new_height
        )

    return image, {
        "original_size": original_size,
        "processed_size": image.size,
        "was_resized": was_resized,
    }


def _run_ocr_sync(image: Image.Image, ocr_lang: str) -> list:
    """
    Synchronous OCR operation to be run in thread pool.

    :param image: Preprocessed PIL Image
    :param ocr_lang: EasyOCR language code
    :return: List of OCR detections
    """
    # Convert PIL Image to numpy array (EasyOCR expects numpy array, not PIL Image)
    image_array = np.array(image)
    return reader.readtext(image_array)


async def perform_ocr(image_bytes: bytes, lang: str) -> dict:
    """
    Run OCR on the given image bytes using EasyOCR.
    Uses thread pool to avoid blocking the async event loop.

    :param image_bytes: Raw image bytes
    :param lang: Language code (e.g., 'en', 'uk', 'ru')
    :return: Dict with text, lang, lines, metadata
    """
    start_time = time.time()

    # Load and validate image
    try:
        image = Image.open(io.BytesIO(image_bytes))
        if image.mode != "RGB":
            image = image.convert("RGB")
    except Exception as exc:  # pylint: disable=broad-except
        logger.error("Failed to open image: %s", exc)
        raise HTTPException(
            status_code=400, detail=f"Invalid image: {exc}") from exc

    # Preprocess image (resize if needed)
    image, preprocess_meta = preprocess_image(image)

    ocr_lang = LANG_MAP.get(lang, "en")
    logger.info("Using OCR language: %s", ocr_lang)

    # Run OCR in thread pool to avoid blocking async loop
    try:
        loop = asyncio.get_event_loop()
        result = await loop.run_in_executor(
            executor,
            _run_ocr_sync,
            image,
            ocr_lang
        )
    except Exception as exc:  # pylint: disable=broad-except
        logger.error("EasyOCR processing error: %s", exc)
        raise HTTPException(
            status_code=500, detail=f"OCR processing failed: {exc}") from exc

    # Parse results
    lines = []
    full_text = []

    for detection in result:
        bbox, text, confidence = detection
        box = [[int(point[0]), int(point[1])] for point in bbox]
        lines.append(
            {
                "text": text,
                "confidence": round(float(confidence), 4),
                "box": box,
            },
        )
        full_text.append(text)

    processing_time = time.time() - start_time
    result_text = " ".join(full_text)

    logger.info(
        "OCR completed in %.2fs. Found %d lines, %d chars",
        processing_time,
        len(lines),
        len(result_text),
    )

    return {
        "text": result_text,
        "lang": lang,
        "lines": lines,
        "metadata": {
            "processing_time": round(processing_time, 3),
            "lines_count": len(lines),
            "image_size": len(image_bytes),
            "engine": "EasyOCR",
            "preprocessing": preprocess_meta,
        },
    }
