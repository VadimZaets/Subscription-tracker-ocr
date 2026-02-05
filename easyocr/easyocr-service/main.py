from fastapi import FastAPI, File, UploadFile, Form, HTTPException
from fastapi.responses import JSONResponse
import easyocr
from PIL import Image
import io
import time
import logging

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="EasyOCR Service", version="1.0.0")

# Language mapping (EasyOCR uses different codes)
LANG_MAP = {
    "en": "en",
    "uk": "uk",
    "ukr": "uk",
    "ru": "ru",
    "ch": "ch_sim",
    "ch_sim": "ch_sim",
    "ch_tra": "ch_tra",
    "fr": "fr",
    "de": "de",
    "es": "es",
    "it": "it",
    "pt": "pt",
    "pl": "pl",
    "ja": "ja",
    "ko": "ko",
    "ar": "ar",
}

# Initialize reader with common languages (loaded once at startup)
# Add more languages as needed - each language adds memory usage
logger.info("Initializing EasyOCR reader...")
reader = easyocr.Reader(
    ['en', 'uk', 'ru'],  # Start with English, Ukrainian, Russian
    gpu=False,
    verbose=False
)
logger.info("EasyOCR reader initialized successfully")


@app.get("/health")
async def health():
    """Health check endpoint"""
    return {"status": "healthy", "engine": "EasyOCR"}


@app.get("/")
async def root():
    """API information"""
    return {
        "service": "EasyOCR Service",
        "version": "1.0.0",
        "endpoints": {
            "health": "GET /health",
            "ocr": "POST /ocr"
        }
    }


@app.post("/ocr")
async def perform_ocr(
    file: UploadFile = File(...),
    lang: str = Form(default="en")
):
    """
    Perform OCR on uploaded image
    
    - file: Image file (JPEG, PNG)
    - lang: Language code (en, uk, ru, ch, fr, de, es, etc.)
    """
    start_time = time.time()
    
    try:
        # Read image bytes
        image_bytes = await file.read()
        logger.info(f"Received image: {len(image_bytes)} bytes, lang: {lang}")
        
        # Open image with PIL
        try:
            image = Image.open(io.BytesIO(image_bytes))
            # Convert to RGB if necessary (handles RGBA, etc.)
            if image.mode != 'RGB':
                image = image.convert('RGB')
        except Exception as e:
            logger.error(f"Failed to open image: {e}")
            raise HTTPException(status_code=400, detail=f"Invalid image: {str(e)}")
        
        # Map language code
        ocr_lang = LANG_MAP.get(lang, "en")
        logger.info(f"Using OCR language: {ocr_lang}")
        
        # Perform OCR
        # EasyOCR accepts PIL Image, numpy array, or file path
        result = reader.readtext(image)
        
        # Parse results
        lines = []
        full_text = []
        
        for detection in result:
            bbox, text, confidence = detection
            
            # Convert bbox to list of [x, y] points
            box = [[int(point[0]), int(point[1])] for point in bbox]
            
            lines.append({
                "text": text,
                "confidence": round(float(confidence), 4),
                "box": box
            })
            full_text.append(text)
        
        processing_time = time.time() - start_time
        result_text = " ".join(full_text)
        
        logger.info(f"OCR completed in {processing_time:.2f}s. Found {len(lines)} lines, {len(result_text)} chars")
        
        return JSONResponse({
            "text": result_text,
            "lang": lang,
            "lines": lines,
            "metadata": {
                "processing_time": round(processing_time, 3),
                "lines_count": len(lines),
                "image_size": len(image_bytes),
                "engine": "EasyOCR"
            }
        })
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"OCR processing error: {str(e)}")
        raise HTTPException(status_code=500, detail=f"OCR processing failed: {str(e)}")
