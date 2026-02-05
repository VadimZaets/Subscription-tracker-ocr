import logging

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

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

# Languages to preload at startup. Each language adds memory usage.
PRELOADED_LANGUAGES = ["en", "uk", "ru"]

