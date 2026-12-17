"""Exercise the push script against local rclone directories and a fake CDN."""

import json
import os
import pty
import shutil
import subprocess
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

SCRIPT = Path(__file__).resolve().parents[2] / "sync_r2.sh"


@unittest.skipUnless(shutil.which("rclone"), "requires rclone")
class SyncTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.local = self.root / "pipeline/library"
        self.remote = self.root / "remote"
        self.pending = self.root / "pipeline/work/r2-purge.txt"
        self.local.mkdir(parents=True)
        self.remote.mkdir()
        (self.local / "catalog.json").write_text('{"lessons":[{}]}')
        self.script = self.root / "sync_r2.sh"
        script = SCRIPT.read_text().replace('REMOTE="cf-r2:astra"', 'REMOTE="$ROOT/remote"')
        self.assertNotIn("cf-r2:", script)
        self.script.write_text(script)
        self.executable("pipeline/.env/bin/python", "exit 0")
        self.executable("curl", """
echo "${!#}" >> requests
echo "{\\"success\\":${PURGE_OK:-true}}"
""")
        # Simulate changes between planning, copying and deleting.
        self.executable("rclone", """
if [[ "$1" == check && "$CHANGE" == incomplete ]]; then
    while [[ "$1" != --combined && $# -gt 0 ]]; do shift; done
    echo '- old' > "$2"
    exit 1
fi
if [[ "$1" == copy && "$CHANGE" == move ]]; then
    mv pipeline/library/new pipeline/library/moved
fi
"$REAL_RCLONE" "$@" || exit $?
if [[ "$1" == copy ]]; then
    case "$CHANGE" in
        fail) exit 7 ;;
        new) touch remote/late ;;
        restore) touch pipeline/library/old ;;
        corrupt) echo 'wrong content' > remote/new ;;
    esac
fi
""")

    def executable(self, name, body):
        file = self.root / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text("#!/bin/bash\n" + body)
        file.chmod(0o755)

    def push(self, *args, expected=0, **env):
        master, slave = pty.openpty()
        try:
            os.write(master, b"yes\n")
            result = subprocess.run(
                ["bash", self.script, *args], cwd=self.root, stdin=slave,
                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=30,
                env=dict(PATH=f"{self.root}:{os.environ['PATH']}", HOME=str(self.root),
                         REAL_RCLONE=shutil.which("rclone"), CLOUDFLARE_ZONE_ID="test",
                         CLOUDFLARE_API_TOKEN="test", **env),
            )
        finally:
            os.close(master)
            os.close(slave)
        self.assertEqual(result.returncode, expected, result.stdout)
        return result.stdout

    def test_incomplete_check_aborts_before_mutations(self):
        (self.remote / "old").touch()
        self.push(CHANGE="incomplete", expected=1)
        self.assertTrue((self.remote / "old").exists())
        self.assertFalse(self.pending.exists())
        self.assertFalse((self.root / "requests").exists())

    def test_only_confirmed_keys_are_deleted(self):
        (self.remote / "old").touch()
        (self.remote / "user").mkdir()
        (self.remote / "user/data").touch()
        (self.local / "user").mkdir()
        (self.local / "user/private").touch()
        (self.local / "lessons").mkdir()
        (self.local / "lessons/new").write_text("new")
        (self.remote / "lessons").mkdir()
        (self.remote / "lessons/# it’s old.mp3").touch()
        self.push(CHANGE="new")
        self.assertFalse((self.remote / "old").exists())
        self.assertTrue((self.remote / "late").exists())
        self.assertTrue((self.remote / "user/data").exists())
        self.assertFalse((self.remote / "user/private").exists())
        self.assertFalse((self.remote / "lessons/# it’s old.mp3").exists())
        self.assertEqual((self.remote / "lessons/new").read_text(), "new")

    def test_restored_file_cancels_deletion(self):
        (self.remote / "old").touch()
        self.push(CHANGE="restore", expected=1)
        self.assertTrue((self.remote / "old").exists())

    def test_missing_upload_on_both_sides_prevents_deletion(self):
        (self.remote / "old").write_text("original")
        (self.local / "new").write_text("original")
        self.push(CHANGE="move", expected=1)
        self.assertFalse((self.remote / "new").exists())
        self.assertTrue((self.remote / "old").exists())

    def test_mismatched_upload_prevents_deletion(self):
        (self.remote / "old").touch()
        (self.local / "new").write_text("expected")
        self.push(CHANGE="corrupt", expected=1)
        self.assertTrue((self.remote / "old").exists())

    def test_overlapping_push_cannot_replace_pending_purge(self):
        (self.remote / "asset").write_text("before")
        (self.local / "asset").write_text("after")
        self.executable("curl", """
if [[ -z "$NESTED" ]]; then
    NESTED=yes bash sync_r2.sh > second.log 2>&1
    echo $? > second.code
fi
echo '{"success":true}'
""")
        self.push()
        self.assertNotEqual((self.root / "second.code").read_text().strip(), "0")
        self.assertIn("正在推送", (self.root / "second.log").read_text())
        self.push()  # The first process released its lock.

    def test_partial_upload_purges_without_deleting(self):
        (self.remote / "old").touch()
        for folder, text in [(self.local, "new"), (self.remote, "previous")]:
            (folder / "a #1.mp3").write_text(text)
        self.push(CHANGE="fail", expected=7)
        self.assertTrue((self.remote / "old").exists())
        self.assertEqual((self.remote / "a #1.mp3").read_text(), "new")
        urls = json.loads((self.root / "requests").read_text())["files"]
        self.assertIn("https://assets.astra.shiyu.me/a%20%231.mp3", urls)

    def test_failed_purge_retries_even_after_remote_matches(self):
        (self.remote / "old").touch()
        self.push("--dry-run")
        self.assertTrue((self.remote / "old").exists())
        self.assertFalse(self.pending.exists())
        self.assertFalse((self.root / "requests").exists())
        self.push(PURGE_OK="false", expected=1)
        self.assertFalse((self.remote / "old").exists())
        self.assertTrue(self.pending.exists())
        self.push()
        self.assertFalse(self.pending.exists())
        requests = (self.root / "requests").read_text().splitlines()
        self.assertEqual(len(requests), 2)
        self.assertEqual(requests[0], requests[1])
