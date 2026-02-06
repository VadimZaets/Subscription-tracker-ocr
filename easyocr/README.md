# OCR Service - Docker Deployment

Self-hosted OCR service using **EasyOCR** with Docker Compose for VPS deployment.

## Requirements

- **OS:** Ubuntu 20.04+ / Debian 11+
- **CPU:** 4 cores (minimum 2 cores for light testing)
- **RAM:** 4GB (minimum 3GB)
- **Storage:** 15GB
- **Software:** Docker 20.10+ & Docker Compose 2.0+

---

## Deployment Steps

### 1. Install Docker

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo curl -L "https://github.com/docker/compose/releases/latest/download/docker-compose-$(uname -s)-$(uname -m)" -o /usr/local/bin/docker-compose
sudo chmod +x /usr/local/bin/docker-compose
```

### 2. Clone & Deploy

```bash
cd /opt
git clone <YOUR_REPO_URL> selfhosted-ocr
cd selfhosted-ocr/easyocr

# Optional: customize environment for this VPS
nano .env

# Deploy (first run downloads models ~200MB, takes 2-3 min)
docker-compose up --build -d
```

### 4. Verify

```bash
# Wait 1-2 minutes for EasyOCR to initialize on first run
curl http://localhost:3000/health
```

---

## API Usage

### Health Check
```bash
curl http://YOUR_VPS_IP:3000/health
```

### OCR Request
```bash
curl -X POST http://YOUR_VPS_IP:3000/ocr \
  -H "Content-Type: application/json" \
  -d '{"image_url":"https://example.com/business-card.jpg","language":"en"}'
```

### Response Format

```json
{
  "text": "John Smith\nSenior Developer\njohn@company.com",
  "language": "en",
  "lines": [
    {"text": "John Smith", "confidence": 0.95, "box": [[x1,y1], ...]},
    {"text": "Senior Developer", "confidence": 0.92, "box": [...]},
    {"text": "john@company.com", "confidence": 0.98, "box": [...]}
  ],
  "metadata": {
    "processing_time": 2.34,
    "lines_count": 3,
    "engine": "EasyOCR"
  }
}
```

---

## Basic runbook

- **Start services**

  ```bash
  docker compose up -d
  ```

- **Check health**

  ```bash
  curl http://<HOST_OR_IP>:3000/health
  ```

- **View logs**

  ```bash
  docker compose logs -f
  ```

## Maintenance

```bash
# From the easyocr directory:

# View logs
docker-compose logs -f

# Restart
docker-compose restart

# Update code and recreate containers
git pull
docker compose up --build -d

# Status
docker-compose ps
```