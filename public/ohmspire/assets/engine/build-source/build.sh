#!/usr/bin/env bash
# Rebuild site/static/wasm/ngspice/ngspice.{js,wasm}: the SPICE engine used by /tools/spice/ (and offered to
# circuit-sim). ngspice 47 (Modified BSD; see LICENSE.txt), from the official release tarball, built as its
# shared-library API ("ngshared") but linked statically into one WebAssembly module with ngwrap.c (this
# directory), which forwards ngspice's output and hands the page every plot's vectors.
#
# Left out, on purpose: XSPICE (code models would need dlopen), OSDI/Verilog-A (needs dlopen), KLU (LGPL-2.1;
# ngspice falls back to its own Sparse 1.3 solver, MIT-style) and CIDER. What is compiled in is Modified BSD
# except: src/frontend/numparam (.param handling; LGPL-2.0-or-later), src/maths/sparse (MIT-style) and the
# cppduals header used by the HICUM2 model (MPL-2.0). The module is linked statically, so to meet the LGPL
# and MPL this script, ngwrap.c and the exact upstream tarball (URL + SHA-256 below) are published beside the
# build in /wasm/ngspice/build-source/ — anyone can rebuild it, or relink with a changed numparam.
#
# ngspice 47 does not compile without XSPICE (cktsopt.c uses OPT_ENH_RSHUNT, which only the XSPICE options
# enum defines), so the build passes -DOPT_ENH_RSHUNT=108 — the value it has in that enum. No source changes.
# Its configure script asks libtool for shared convenience libraries in ngshared mode; Emscripten has
# none, so make is run with STATIC=-static and without -shared.
#
# Needs Emscripten (brew install emscripten; built with 6.0.12). Usage: tools/wasm/ngspice/build.sh
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
OUT=$REPO/site/static/wasm/ngspice
VER=${NGSPICE_VER:-47}
SHA=${NGSPICE_SHA256:-894e649651f1838a14095e5a5439e7d3aa63e87ede14d283173fda4fcdef675f}
WORK=${WORK:-$(mktemp -d)}
cd "$WORK"
[ -f "ngspice-$VER.tar.gz" ] || curl -sSfL -o "ngspice-$VER.tar.gz" "https://sourceforge.net/projects/ngspice/files/ng-spice-rework/$VER/ngspice-$VER.tar.gz/download"
echo "$SHA  ngspice-$VER.tar.gz" | shasum -a 256 -c -
rm -rf "ngspice-$VER" && tar xzf "ngspice-$VER.tar.gz"
cd "ngspice-$VER" && mkdir -p build && cd build
CF="-O2 -DOPT_ENH_RSHUNT=108"
emconfigure ../configure --host=wasm32-unknown-emscripten --with-ngshared --disable-shared --enable-static \
  --disable-xspice --disable-osdi --disable-klu --disable-openmp --disable-debug --without-x \
  --with-readline=no --with-fftw3=no CFLAGS="$CF" >configure.log
emmake make -j"$(sysctl -n hw.ncpu 2>/dev/null || nproc)" STATIC=-static libngspice_la_CFLAGS= libngspice_la_LDFLAGS=-static CFLAGS="$CF" >make.log
cd src
emcc -O2 -DHAVE_CONFIG_H -DSHARED_MODULE -Iinclude -I../../src/include -c "$HERE/ngwrap.c" -o ngwrap.o
mkdir -p "$OUT"
em++ -O2 ngwrap.o .libs/libngspice.a -o "$OUT/ngspice.js" \
  -sMODULARIZE=1 -sEXPORT_NAME=createNgspice -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 \
  -sSTACK_SIZE=4MB -sFORCE_FILESYSTEM=1 \
  -sEXPORTED_FUNCTIONS=_ngw_init,_ngw_cmd,_ngw_plots,_malloc,_free \
  -sEXPORTED_RUNTIME_METHODS=FS,cwrap,UTF8ToString,HEAPF64
cp ../../COPYING "$OUT/LICENSE.txt"
echo "built: $(ls -l "$OUT"/ngspice.* | awk '{print $5, $9}' | tr '\n' ' ')"
