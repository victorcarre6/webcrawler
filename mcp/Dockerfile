# syntax=docker/dockerfile:1
FROM python:3.12-slim

WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1

# versions figées sur celles vérifiées dans uv.lock
RUN pip install --no-cache-dir fastmcp==4.0.3 httpx==0.28.1

COPY server.py ./

EXPOSE 8000
USER nobody
CMD ["python", "server.py"]
