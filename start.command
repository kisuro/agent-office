#!/bin/sh
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export PYTHONUTF8=1
python3 start.py && exit 0
echo 'Check that Python 3.11 or later is installed. Press Enter to close.'
read -r answer
exit 1
