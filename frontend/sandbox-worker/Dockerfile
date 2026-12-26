FROM python:3.12-alpine AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY auth.py contract.py runner.py server.py ./
USER 65532:65532
EXPOSE 8080
CMD ["python", "server.py"]

# sandbox.v2 bounded execution worker: a separate runtime with a separate command.
# It contains no v1 server code, no database, no control-plane credentials, no host
# mounts and no Docker socket. The operator-pinned verification toolchain lives at
# /opt/rimora-toolchain/bin (layered by deployment builds; see
# docs/guides/sandbox-exec-operations.md). The bundled `selftest` tool works on the
# stock base image so CI can exercise execute -> cleanup -> patch without it.
FROM python:3.12-alpine AS exec
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY auth.py exec_contract.py toolchain.py exec_runner.py exec_server.py selftest.py ./
USER 65532:65532
EXPOSE 8080
CMD ["python", "exec_server.py"]

# CI-only targets: the deployable runtime images do not contain tests/probes.
# The v1 verify image carries the v1 tests only: the sandbox.v2 test modules import
# exec modules that are deliberately absent from this image (they are certified
# in-container by the exec-verify target and on the host by the sandbox-verify job).
FROM runtime AS verify
COPY --chown=65532:65532 tests/test_auth.py tests/test_contract.py tests/test_runner.py tests/test_server.py /app/tests/
COPY --chown=65532:65532 topology_probe.py /app/

FROM exec AS exec-verify
COPY --chown=65532:65532 auth.py contract.py runner.py server.py ./
COPY --chown=65532:65532 tests/ /app/tests/
COPY --chown=65532:65532 topology_probe.py exec_topology_probe.py exec_toolchain_probe.py /app/

# ---------------------------------------------------------------------------
# FU1 PROPOSAL (pending operator digest & checksum review):
# Operator-pinned /opt/rimora-toolchain layer for sandbox.v2.
# Exact versions derived from package-lock.json and .github/workflows/ci.yml:
#   - node: 22-alpine (CI matrix: [20, 22])
#   - typescript: 5.9.3 (tsc)
#   - eslint: 9.39.4 (eslint)
#   - next: 16.4.6 (next)
#
# Stock `exec` stage above remains unchanged (selftest-only, fail-closed) until
# an operator replaces PENDING_OPERATOR_DIGEST with verified image/tarball
# digests and approves building `--target exec-toolchain`.
# ---------------------------------------------------------------------------
FROM node:22-alpine@sha256:PENDING_OPERATOR_DIGEST AS toolchain
WORKDIR /opt/rimora-toolchain
RUN npm install --no-save --ignore-scripts \
      typescript@5.9.3 \
      eslint@9.39.4 \
      next@16.4.6 \
    && mkdir -p /opt/rimora-toolchain/bin \
    && ln -sf /usr/local/bin/node /opt/rimora-toolchain/bin/node \
    && ln -sf /opt/rimora-toolchain/node_modules/.bin/tsc /opt/rimora-toolchain/bin/tsc \
    && ln -sf /opt/rimora-toolchain/node_modules/.bin/eslint /opt/rimora-toolchain/bin/eslint \
    && ln -sf /opt/rimora-toolchain/node_modules/.bin/next /opt/rimora-toolchain/bin/next \
    && sha256sum /opt/rimora-toolchain/bin/node \
                 /opt/rimora-toolchain/bin/tsc \
                 /opt/rimora-toolchain/bin/eslint \
                 /opt/rimora-toolchain/bin/next \
       > /opt/rimora-toolchain/SHA256SUMS

FROM exec AS exec-toolchain
COPY --from=toolchain --chown=65532:65532 /opt/rimora-toolchain /opt/rimora-toolchain