# Self-hosted OCR Services

A collection of self-hosted OCR (Optical Character Recognition) services, deployable with Docker Compose.

## Overview

This repository contains multiple OCR solutions you can run on your own infrastructure (VPS, server, or local machine). Each service exposes an HTTP API for extracting text from images.

## Available OCR Services

| Service     | Directory   | Engine   | Description                                      |
|------------|-------------|----------|--------------------------------------------------|
| **EasyOCR** | [`easyocr/`](easyocr/) | EasyOCR  | High-accuracy OCR with Python backend + Node.js API wrapper. Suited for business cards and general text. |
| **Tesseract** | [`tesseract/`](tesseract/) | Tesseract | Lightweight OCR with Node.js wrapper. Supports 100+ languages, HEIC/HEIF, and common image formats. |

## Quick Start

- **EasyOCR:** See [easyocr/README.md](easyocr/README.md) for deployment and API usage.
- **Tesseract:** See [tesseract/README.md](tesseract/README.md) for deployment and API usage.

Each service has its own `docker-compose.yml` and can be deployed independently.

## Requirements

- Docker & Docker Compose
- See each service’s README for OS, CPU, RAM, and storage requirements.

## License

See individual service directories for license information.
