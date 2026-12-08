#!/usr/bin/env bash
set +x
set -e
# Export an explicitly selected key to a NEW private file, never to stdout.
if [ "$#" -ne 2 ] || [[ "$1" == --* ]]; then
  echo 'Usage: export_keystore_base64.sh /protected/release.keystore /protected/release.keystore.base64' >&2
  exit 1
fi
python3 - "$1" "$2" <<'PYTHON'
import base64
import os
import sys
from pathlib import Path
try:
    source = Path(sys.argv[1])
    if not source.is_file():
        raise ValueError()
    data = source.read_bytes()
    if not data:
        raise ValueError()
    fd = os.open(sys.argv[2], os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'wb') as output:
        output.write(base64.b64encode(data))
except (OSError, ValueError):
    sys.exit('Export failed: require a readable nonempty keystore and a new writable destination.')
print('Private base64 file created. Import it into your protected CI secret store; do not commit it.')
PYTHON
