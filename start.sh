#!/usr/bin/env sh
# bg-remover: start a local server and open the tool (macOS / Linux)
cd "$(dirname "$0")" || exit 1
if command -v python3 >/dev/null 2>&1; then exec python3 serve.py "$@"
elif command -v python >/dev/null 2>&1; then exec python serve.py "$@"
fi
echo "Python 3 not found: https://www.python.org/downloads/"
exit 1
