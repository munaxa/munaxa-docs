# The development ICAP antivirus scanner — c-icap's virus_scan service in front of ClamAV, with the
# configuration in this directory. Test and development infrastructure, like MinIO beside it in
# ../docker-compose.yml; it is what the API's `AV_DRIVER=ICAP` adapter is validated against.
#
# Signatures are not baked in: `freshclam` fetches ClamAV's official databases when the container
# starts, into the `antivirus-signatures` volume, so a stale image never scans with stale signatures.
# Ubuntu 24.04 pinned by digest (the multi-platform index of ubuntu:noble-20261110), so a rebuild
# starts from the same bytes; `upgrade` below still takes the later security fixes. To move it,
# resolve a newer dated noble tag's index digest and let CI's build and scan prove it.
FROM ubuntu:noble-20261110@sha256:73b999393d07f2bf65a40373778a44dc9a6d54ad7718d29247d8ff9413c4d6a8

# `upgrade` first: the base image only carries the updates published before it was built, so the
# image takes Ubuntu's later security fixes for packages already in it (zlib and xz-utils on
# 2026-10-23: CVE-2026-85091, USN-8945-1). It changes Ubuntu packages only, never ClamAV's or
# c-icap's own version line.
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y --no-install-recommends \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      ca-certificates clamav-daemon clamav-freshclam c-icap libc-icap-mod-virus-scan \
 && rm -rf /var/lib/apt/lists/*

COPY clamd.conf /etc/munaxa-antivirus/clamd.conf
COPY c-icap.conf /etc/munaxa-antivirus/c-icap.conf
COPY entrypoint.sh /usr/local/bin/munaxa-antivirus
COPY has-signatures.sh /usr/local/bin/has-signatures
# Inside the container the ICAP port faces the compose network rather than loopback. The c-icap module
# paths in c-icap.conf name x86_64; on an ARM build they are rewritten to the build's own architecture. The runtime
# directories belong to `clamav`, the account the container runs as (below).
RUN sed -i 's/^Port 127.0.0.1:1344$/Port 0.0.0.0:1344/' /etc/munaxa-antivirus/c-icap.conf \
 && sed -i "s#/usr/lib/x86_64-linux-gnu/#/usr/lib/$(uname -m)-linux-gnu/#" /etc/munaxa-antivirus/c-icap.conf \
 && test -d "/usr/lib/$(uname -m)-linux-gnu/c_icap" \
 && chmod 755 /usr/local/bin/munaxa-antivirus /usr/local/bin/has-signatures \
 && mkdir -p /var/run/clamav /var/run/c-icap /var/log/c-icap \
 && chown clamav:clamav /var/run/clamav /var/run/c-icap /var/log/c-icap \
 && test "$(id -u clamav):$(id -g clamav)" = "101:102"

# Ubuntu's `login` and `passwd` (shadow 4.13+dfsg1-4ubuntu3.4) scan with CVE-2026-150246 (HIGH), and Ubuntu has no
# fixed build yet (CI scan, 17 Dec 2026). Nothing in this image uses them at run time: the container never runs as
# root (USER below), so nothing can log in, su or change an account, and the clamav account they were needed for at
# install exists already (asserted again here). They are purged from the image; --force-depends because adduser,
# used only while installing, depends on passwd. When Ubuntu ships a fixed shadow, this step can go.
RUN dpkg --purge --force-depends --force-remove-essential login passwd \
 && test "$(id -u clamav):$(id -g clamav)" = "101:102"

EXPOSE 1344
# The container never starts as root. Without root nothing can switch users, so every process —
# freshclam, clamd and c-icap — runs as the one account that owns the signatures: `clamav`, the
# account freshclam and clamd already dropped to. Numeric so an orchestrator can enforce
# runAsNonRoot; the RUN above asserts clamav is 101:102, so a repackaging that renumbers it fails
# the build instead of starting as the wrong account.
USER 101:102
ENTRYPOINT ["/usr/local/bin/munaxa-antivirus"]
