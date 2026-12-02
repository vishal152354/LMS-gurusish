#!/usr/bin/env python3
"""
Upload the built frontend (LMS-FE/dist) to an FTP folder, e.g. Hostinger's public_html/vishal.

    npx vite build --mode gurusish
    python3 scripts/ftp-deploy.py --host ftp.gurusish.in --user <ftp username> --dir /

The password is asked for in the terminal (never stored or passed on the command line).
Uses FTP over TLS when the server offers it. Old asset files on the server are left alone:
index.html is uploaded last, so visitors switch to the new version in one step.
"""
import argparse, ftplib, getpass, os, sys
from pathlib import Path

DIST = Path(__file__).resolve().parent.parent / "dist"


def connect(host: str, port: int, user: str, password: str) -> ftplib.FTP:
    try:
        ftp = ftplib.FTP_TLS()
        ftp.connect(host, port, timeout=30)
        ftp.login(user, password)
        ftp.prot_p()                       # encrypt file transfers too
        print("Connected with FTP over TLS.")
        return ftp
    except ftplib.error_perm:
        raise                              # wrong username or password
    except Exception as e:
        print(f"TLS not available ({e}); falling back to plain FTP.")
        ftp = ftplib.FTP()
        ftp.connect(host, port, timeout=30)
        ftp.login(user, password)
        return ftp


def ensure_dir(ftp: ftplib.FTP, path: str):
    try:
        ftp.mkd(path)
    except ftplib.error_perm:
        pass                               # already exists


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--host", required=True)
    ap.add_argument("--port", type=int, default=21)
    ap.add_argument("--user", required=True)
    ap.add_argument("--dir", default="/", help="remote folder that serves the site (default: the login folder)")
    args = ap.parse_args()

    if not (DIST / "index.html").exists():
        sys.exit("dist/index.html not found. Build first: npx vite build --mode gurusish")
    files = sorted(p for p in DIST.rglob("*") if p.is_file())
    files.sort(key=lambda p: p.name == "index.html")     # index.html last

    for attempt in range(3):
        password = getpass.getpass(f"FTP password for {args.user}: ")
        try:
            ftp = connect(args.host, args.port, args.user, password)
            break
        except ftplib.error_perm as e:
            print(f"Login refused by the server ({str(e).strip()}). Check the username and password and try again.")
    else:
        sys.exit("Three failed logins — stopping so the server doesn't lock the account.")
    ftp.cwd(args.dir)
    root = ftp.pwd().rstrip("/")
    existing = ftp.nlst()
    print(f"Remote folder: {root or '/'}  (currently holds: {', '.join(existing[:12]) or 'nothing'}"
          f"{' …' if len(existing) > 12 else ''})")
    if input(f"Upload {len(files)} files here? [y/N] ").strip().lower() != "y":
        ftp.quit()
        sys.exit("Cancelled — nothing uploaded.")

    for p in files:
        rel = p.relative_to(DIST).as_posix()
        parts = rel.split("/")
        for i in range(1, len(parts)):
            ensure_dir(ftp, f"{root}/{'/'.join(parts[:i])}")
        with open(p, "rb") as fh:
            ftp.storbinary(f"STOR {root}/{rel}", fh)
        print(f"  ✓ {rel}")
    ftp.quit()
    print("Done.")


if __name__ == "__main__":
    main()
