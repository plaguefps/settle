#!/usr/bin/env python3
import hashlib
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[4]


def identity(pid):
    try:
        return Path(f'/proc/{pid}/stat').read_text().rsplit(')', 1)[1].split()[19]
    except FileNotFoundError:
        return None


def git(*args):
    return subprocess.check_output(['git', '-C', str(ROOT), *args], text=True).strip()


def source_fingerprint():
    names = subprocess.check_output(
        ['git', '-C', str(ROOT), 'ls-files', '--cached', '--others', '--exclude-standard', '-z']
    )
    digest = hashlib.sha256()
    for name in sorted(set(names.split(b'\0')) - {b''}):
        path = ROOT / os.fsdecode(name)
        digest.update(name + b'\0')
        if path.is_symlink():
            digest.update(b'link\0' + os.fsencode(os.readlink(path)))
        elif path.is_file():
            digest.update(b'file\0' + hashlib.sha256(path.read_bytes()).digest())
        else:
            digest.update(b'absent\0')
    return digest.hexdigest()


def owned(record):
    pid = record['pid']
    if identity(pid) != record['start']:
        raise SystemExit('Owner absent or PID reused. Refusing to signal.')
    if Path(f'/proc/{pid}/cwd').resolve() != ROOT or os.getpgid(pid) != pid:
        raise SystemExit('Owner cwd or process group changed. Refusing to signal.')


command, directory = sys.argv[1:]
run = Path(directory).resolve()
record_path = run / 'instance.json'
if command == 'launch':
    run.mkdir(parents=True, exist_ok=True)
    with record_path.open('x') as record_file:
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        argv = ['vp', 'run', '@settle/web#dev', '--host', '127.0.0.1', '--port', str(port), '--strictPort']
        with (run / 'server.log').open('wb') as log:
            process = subprocess.Popen(argv, cwd=ROOT, stdout=log, stderr=log, start_new_session=True)
        record = dict(pid=process.pid, start=identity(process.pid), cwd=str(ROOT), port=port,
                      head=git('rev-parse', 'HEAD'), dirty=git('status', '--porcelain'),
                      source=source_fingerprint(), command=argv)
        json.dump(record, record_file, indent=2)
    print(json.dumps(record, indent=2))
    print('Wait for VITE ready in server.log, then run doctor. Strict port prevents collision fallback.')
else:
    record = json.loads(record_path.read_text())
    if command == 'doctor':
        owned(record)
        assert git('rev-parse', 'HEAD') == record['head'], 'Git head changed since launch'
        assert git('status', '--porcelain') == record['dirty'], 'Working tree changed since launch'
        assert source_fingerprint() == record['source'], 'Source contents changed since launch'
        port = record['port']
        inodes = set()
        for table in ['tcp', 'tcp6']:
            for line in Path(f'/proc/net/{table}').read_text().splitlines()[1:]:
                fields = line.split()
                if int(fields[1].split(':')[1], 16) == port and fields[3] == '0A':
                    inodes.add(fields[9])
        listeners = []
        for proc in Path('/proc').iterdir():
            if not proc.name.isdigit():
                continue
            try:
                if any(fd.readlink().as_posix() in {f'socket:[{i}]' for i in inodes} for fd in (proc / 'fd').iterdir()):
                    listeners.append(int(proc.name))
            except (FileNotFoundError, PermissionError, ProcessLookupError):
                continue
        assert listeners and all(os.getpgid(pid) == record['pid'] for pid in listeners), 'Port is not owned by this run'
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/', timeout=5) as response:
            html = response.read().decode()
            assert 'Settle' in html and 'id="root"' in html, 'Wrong app HTML'
        print(json.dumps(dict(record, listeners=listeners, node=subprocess.check_output(['node', '--version'], text=True).strip(), vp=subprocess.check_output(['vp', '--version'], text=True).strip()), indent=2))
        print('Process checks passed. Browser doctor in SKILL.md is still required.')
    elif command == 'cleanup':
        owned(record)
        os.killpg(record['pid'], signal.SIGTERM)
        for _ in range(50):
            if identity(record['pid']) is None:
                break
            time.sleep(0.1)
        with socket.socket() as sock:
            assert sock.connect_ex(('127.0.0.1', record['port'])) != 0, 'Port still accepts connections'
        (run / 'cleanup.txt').write_text('Owned process group terminated. Port closed. Evidence retained.\n')
        print((run / 'cleanup.txt').read_text())
    else:
        raise SystemExit('Use launch, doctor, or cleanup')
