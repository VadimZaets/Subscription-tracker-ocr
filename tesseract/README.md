# Self-hosted OCR Service (Tesseract)

A self-hosted OCR solution using Tesseract OCR with Docker Compose deployment.

## VPS Requirements

**Minimum:**
- 2 CPU cores
- 2GB RAM
- 10GB storage
- Docker & Docker Compose installed

## Deployment Steps

### 1. Install Docker (if not installed)

```bash
# Update system
sudo apt update && sudo apt upgrade -y

# Install Docker
curl -fsSL https://get.docker.com -o get-docker.sh
sudo sh get-docker.sh

# Install Docker Compose
sudo curl -L "https://github.com/docker/compose/releases/latest/download/docker-compose-$(uname -s)-$(uname -m)" -o /usr/local/bin/docker-compose
sudo chmod +x /usr/local/bin/docker-compose

# Verify installation
docker --version
docker-compose --version
```

### 2. Deploy OCR Service

```bash
# Create project directory
cd /opt
sudo mkdir selfhosted-ocr
cd selfhosted-ocr

# Upload project files:
# - docker-compose.yml
# - ocr-wrapper/ (entire folder)

# Create environment file (optional)
# cp .env.example .env
# nano .env

# Start services
sudo docker-compose up -d

# Check status
sudo docker-compose ps
```

### 3. Verify Deployment

```bash
# Check health
curl http://localhost:3000/health

# Test OCR
curl -X POST http://localhost:3000/ocr \
  -H "Content-Type: application/json" \
  -d '{"image_url":"https://tesseract.projectnaptha.com/img/eng_bw.png","language":"eng"}'
```

## API Endpoints

### POST /ocr
```bash
curl -X POST http://YOUR_VPS_IP:3000/ocr \
  -H "Content-Type: application/json" \
  -d '{
    "image_url": "https://example.com/image.jpg",
    "language": "eng"
  }'
```

**Response:**
```json
{
  "text": "Extracted text...",
  "language": "eng",
  "metadata": {
    "image_size": 524288,
    "processed_at": "2026-02-04T10:30:00.000Z"
  }
}
```

### GET /health
```bash
curl http://YOUR_VPS_IP:3000/health
```

### GET /languages
```bash
curl http://YOUR_VPS_IP:3000/languages
```\

**Usage:**
```bash
# English
curl -X POST http://localhost:3000/ocr -H "Content-Type: application/json" -d '{"image_url":"...","language":"eng"}'

# Ukrainian
curl -X POST http://localhost:3000/ocr -H "Content-Type: application/json" -d '{"image_url":"...","language":"ukr"}'

# Russian
curl -X POST http://localhost:3000/ocr -H "Content-Type: application/json" -d '{"image_url":"...","language":"rus"}'
```

## Troubleshooting

### Services won't start
```bash
sudo docker-compose logs
sudo docker-compose down
sudo docker-compose up --build -d
```

### Check if containers are running
```bash
sudo docker-compose ps
# Both "tesseract" and "ocr-api" should show "Up"
```

### Port already in use
```bash
# Edit docker-compose.yml
# Change "3000:3000" to "3001:3000"
# Then restart: sudo docker-compose up -d
```

### OCR returns empty text
- Verify image URL is publicly accessible
- Check image quality (not blurry, good contrast)
- Test with a simple image first

### Check resource usage
```bash
sudo docker stats
```
---

