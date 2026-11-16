#!/bin/bash
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then echo "Node.js가 설치되어 있지 않습니다. https://nodejs.org 에서 설치하세요."; read -r; exit 1; fi
node server.js
