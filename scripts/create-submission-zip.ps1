$ErrorActionPreference = 'Stop'

$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$output = Join-Path (Split-Path $root) 'krikbuzz-live-submission.zip'

if (Test-Path $output) {
  Remove-Item -LiteralPath $output -Force
}

$files = Get-ChildItem -LiteralPath $root -Recurse -File | Where-Object {
  $relative = $_.FullName.Substring($root.Path.Length).TrimStart('\', '/') -replace '\\', '/'
  $excluded =
    $relative -eq '.env' -or
    $relative -like '.env.*' -and $relative -notlike '.env.example' -or
    $relative -like '.git/*' -or
    $relative -like '*/node_modules/*' -or
    $relative -like '*/node_modules.previous/*' -or
    $relative -like '*/dist/*'

  -not $excluded
}

$staging = Join-Path ([System.IO.Path]::GetTempPath()) ("krikbuzz-submission-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $staging | Out-Null

try {
  foreach ($file in $files) {
    $relative = $file.FullName.Substring($root.Path.Length).TrimStart('\', '/')
    $destination = Join-Path $staging $relative
    New-Item -ItemType Directory -Path (Split-Path $destination) -Force | Out-Null
    Copy-Item -LiteralPath $file.FullName -Destination $destination
  }
  Compress-Archive -Path (Join-Path $staging '*') -DestinationPath $output
  Write-Output $output
} finally {
  Remove-Item -LiteralPath $staging -Recurse -Force
}
