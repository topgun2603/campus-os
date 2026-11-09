# The timetable solver (FastAPI + OR-Tools CP-SAT). Built from the repository root:
#
#   docker build -f services/solver/Dockerfile -t campus-os/solver .
#
# It reads no environment variables; the API sends it the whole problem as JSON.

ARG PYTHON_VERSION=3.12

FROM python:${PYTHON_VERSION}-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Pinned in requirements.txt; ortools ships manylinux wheels for x86_64 and aarch64.
COPY services/solver/requirements.txt ./
RUN pip install -r requirements.txt

COPY services/solver/solver ./solver

# Not root. The service needs to read its code and open a socket, nothing more.
RUN useradd --system --uid 10001 --no-create-home solver
USER solver

EXPOSE 8090

CMD ["uvicorn", "solver.app:app", "--host", "0.0.0.0", "--port", "8090"]
