$ErrorActionPreference = 'Stop'

if (-not (Get-Command gitleaks -ErrorAction SilentlyContinue)) {
  throw 'Install Gitleaks before scanning: https://github.com/gitleaks/gitleaks#installing'
}

Push-Location (git rev-parse --show-toplevel)
try {
  gitleaks dir --redact=100 --no-banner .
  if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
  }

  gitleaks git --redact=100 --no-banner --log-opts='--all' .
  exit $LASTEXITCODE
} finally {
  Pop-Location
}
