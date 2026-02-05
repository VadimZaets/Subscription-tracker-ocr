import io
import time

import easyocr
from fastapi import HTTPException
from PIL import Image

from .config import LANG_MAP, PRELOADED_LANGUAGES, logger


logger.info("Initializing EasyOCR reader...")
reader = easyocr.Reader(
    PRELOADED_LANGUAGES,
    gpu=False,
    verbose=False,
)
logger.info("EasyOCR reader initialized successfully")


async def perform_ocr(image_bytes: bytes, lang: str) -> dict:
  """
  Run OCR on the given image bytes using EasyOCR.

  :param image_bytes: Raw image bytes
  :param lang: Language code (e.g., 'en', 'uk', 'ru')
  :return: Dict with text, lang, lines, metadata
  """
  start_time = time.time()

  try:
      image = Image.open(io.BytesIO(image_bytes))
      if image.mode != "RGB":
          image = image.convert("RGB")
  except Exception as exc:  # pylint: disable=broad-except
      logger.error("Failed to open image: %s", exc)
      raise HTTPException(status_code=400, detail=f"Invalid image: {exc}") from exc

  ocr_lang = LANG_MAP.get(lang, "en")
  logger.info("Using OCR language: %s", ocr_lang)

  try:
      result = reader.readtext(image)
  except Exception as exc:  # pylint: disable=broad-except
      logger.error("EasyOCR processing error: %s", exc)
      raise HTTPException(status_code=500, detail=f"OCR processing failed: {exc}") from exc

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
      },
  }

