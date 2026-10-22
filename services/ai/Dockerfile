# The AI gateway's image. Built from services/ai as the context:
#
#   docker build -t ai-school/ai services/ai
#   docker run --rm -p 127.0.0.1:8000:8000 -e APP_ENV=development \
#     -e AI_SERVICE_TOKEN=dev -e AI_DATABASE_URL=postgresql://ai_school_ai:...@host.docker.internal:5432/ai_school \
#     ai-school/ai
#
# Not wired into infra/ or the image job yet - that is its own item, with the
# task definition, the AI_DATABASE_PASSWORD secret and bootstrap passing it.
#
# APP_ENV defaults to production here because this image is what gets
# deployed, and production refuses the fake model. A container that is meant
# to run the fake says so with -e APP_ENV=development, rather than a deployed
# one running it because somebody forgot a variable.

ARG PYTHON_VERSION=3.12

FROM python:${PYTHON_VERSION}-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Hashed and complete, so --no-deps: nothing is resolved at build time that
# the lock did not name.
COPY requirements.txt ./
RUN pip install --require-hashes --no-deps -r requirements.txt

COPY ai_gateway ./ai_gateway

# Not root. The service needs to read its code and open a socket, nothing more.
RUN useradd --system --uid 10001 --no-create-home ai
USER ai

ENV APP_ENV=production \
    LOG_FORMAT=json \
    AI_HOST=0.0.0.0 \
    AI_PORT=8000

EXPOSE 8000

CMD ["python", "-m", "ai_gateway"]
