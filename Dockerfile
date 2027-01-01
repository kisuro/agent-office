FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd --uid 10001 --system office && mkdir /data && chown office /data
COPY server.py identity.py source_api.py ./
COPY web ./web
ENV OFFICE_CONTAINER=1 OFFICE_DATA=/data PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
USER office
CMD ["python", "server.py", "--server-only", "--headless"]
