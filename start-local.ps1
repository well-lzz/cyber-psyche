$ErrorActionPreference = "Stop"

Set-Location -LiteralPath $PSScriptRoot

if (-not $env:GITHUB_TOKEN) {
  Write-Host "GITHUB_TOKEN is not set. GitHub may rate limit anonymous requests." -ForegroundColor Yellow
}

if (-not $env:DEEPSEEK_API_KEY -and -not $env:OPENAI_API_KEY) {
  Write-Host "No AI API key found. The app will use local rule-based roasts." -ForegroundColor Yellow
}

node server.js
