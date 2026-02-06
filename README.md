# Self-hosted OCR Services

A collection of self-hosted OCR (Optical Character Recognition) services, deployable with Docker Compose. Use EasyOCR - it more reliable and better OCR than Tesseract.

## Overview

This repository contains multiple OCR solutions you can run on your own infrastructure (VPS, server, or local machine). Each service exposes an HTTP API for extracting text from images.

## Available OCR Services

| Service     | Directory   | Engine   | Description                                      |
|------------|-------------|----------|--------------------------------------------------|
| **EasyOCR** | [`easyocr/`](easyocr/) | EasyOCR  | High-accuracy OCR with Python backend + Node.js API wrapper. Suited for business cards and general text. |

## Quick Start

- **EasyOCR:** See [easyocr/README.md](easyocr/README.md) for deployment and API usage.

## Requirements

- Docker & Docker Compose
- See each service’s README for OS, CPU, RAM, and storage requirements.

## License

See individual service directories for license information.
