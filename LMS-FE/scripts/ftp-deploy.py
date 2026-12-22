#!/usr/bin/env python3
"""
Upload the built frontend (LMS-FE/dist) to an FTP folder, e.g. Hostinger's public_html/vishal.

    scripts/build-live.sh          (Pariksha, with the Music Gym in dist/gym)
    python3 scripts/ftp-deploy.py --host ftp.gurusish.in --user <ftp username> --dir /

The password is asked for in the terminal (never stored or passed on the command line).
Uses FTP over TLS when the server offers it. Old asset files on the server are left alone:
index.html is uploaded last, so visitors switch to the new version in one step.
"""
import argparse, ftplib, getpass, os, sys
from pathlib import Path

DIST = Path(__file__).resolve().parent.parent / "dist"
# Same name and size = already uploaded: hashed build files, and the gym's sounds and pictures
UNCHANGING = ("assets/", "gym/assets/", "gym/Audio/", "gym/Backgrounds/")


def connect(host: str, port: int, user: str, password: str) -> ftplib.FTP:
    try:
        ftp = ftplib.FTP_TLS()
        ftp.connect(host, port, timeout=60)
        ftp.login(user, password)          # login (and the password) stay encrypted
        # The files are the public website, so they go over a plain data channel: shared hosts
        # often stall at the end of encrypted file transfers, and the retries trip their firewall.
        ftp.prot_c()
        print("Connected (login encrypted with TLS).")
        return ftp
    except ftplib.error_perm:
        raise                              # wrong username or password
    except Exception as e:
        print(f"TLS not available ({e}); falling back to plain FTP.")
        ftp = ftplib.FTP()
        ftp.connect(host, port, timeout=60)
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
        sys.exit("dist/index.html not found. Build first: scripts/build-live.sh")
    files = sorted(p for p in DIST.rglob("*") if p.is_file())
    # index.html files last, and Pariksha's after the gym's: its buttons lead there
    files.sort(key=lambda p: (p.name == "index.html", p == DIST / "index.html"))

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

    def reconnect():
        nonlocal ftp
        try:
            ftp.close()
        except Exception:
            pass
        ftp = connect(args.host, args.port, args.user, password)
        ftp.cwd(args.dir)

    def remote_size(path: str):
        try:
            ftp.voidcmd("TYPE I")
            return ftp.size(path)
        except Exception:
            return None

    def already_there(path: str, p) -> bool:
        """Hashed assets: same size is enough. index.html etc.: the bytes must match, because a new
        index.html has the same size as the old one (only the hash in its script name changes)."""
        local = p.stat().st_size
        if remote_size(path) != local:
            return False
        if p.relative_to(DIST).as_posix().startswith(UNCHANGING):
            return True
        buf = bytearray()
        try:
            ftp.retrbinary(f"RETR {path}", buf.extend)
        except Exception:
            return False
        return bytes(buf) == p.read_bytes()

    made_dirs: set = set()
    skipped = 0
    for p in files:
        rel = p.relative_to(DIST).as_posix()
        target = f"{root}/{rel}"
        local = p.stat().st_size
        # Built assets have a content hash in their name: same name and size means already uploaded.
        # index.html and .htaccess always go up (they point visitors at the new version).
        if rel.startswith(UNCHANGING) and remote_size(target) == local:
            skipped += 1
            continue
        parts = rel.split("/")
        for attempt in range(1, 5):
            try:
                for i in range(1, len(parts)):
                    d = f"{root}/{'/'.join(parts[:i])}"
                    if d not in made_dirs:
                        ensure_dir(ftp, d)
                        made_dirs.add(d)
                with open(p, "rb") as fh:
                    ftp.storbinary(f"STOR {target}", fh)
                print(f"  ✓ {rel}")
                break
            except (TimeoutError, OSError, EOFError, ftplib.error_temp) as e:
                # Many servers store the file but never answer the end of a transfer. Pause before
                # reconnecting: quick repeated logins get the address blocked by the host's firewall.
                import time
                time.sleep(5 * attempt)
                reconnect()
                if already_there(target, p):
                    print(f"  ✓ {rel}  (confirmed after a slow reply)")
                    break
                if attempt == 4:
                    ftp.quit()
                    sys.exit(f"Could not upload {rel} after 4 tries ({e}). Run the command again: "
                             "it skips files that are already uploaded and carries on.")
                print(f"  … {rel}: {e}; retrying ({attempt}/3)")
    try:
        ftp.quit()
    except Exception:
        pass
    print(f"Done.{f' ({skipped} files were already uploaded.)' if skipped else ''}")


if __name__ == "__main__":
    main()
