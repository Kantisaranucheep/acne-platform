# CPU skeleton. PyTorch / OpenCV / acnedetnet get added when inference lands.
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY worker ./worker

CMD ["arq", "worker.main.WorkerSettings"]
