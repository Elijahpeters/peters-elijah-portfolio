/*
 * ngwrap.c — a thin WebAssembly front for ngspice's shared-library API (sharedspice.h).
 *
 * The page's worker calls:
 *   ngw_init()          once: registers the output/exit callbacks (forwarded to Module.ngOut / Module.ngExit)
 *   ngw_cmd(command)    any ngspice command: "source /c.cir", "run", "destroy all", "remcirc", ...
 *   ngw_plots()         a JSON description of every plot in memory — its name (tran1, ac1, ...), type, title,
 *                       scale and vectors, each with the heap address of its doubles (complex data are
 *                       interleaved re/im). The worker copies the data out of HEAPF64 straight away.
 *
 * Part of geekychris-site (tools/wasm/ngspice). ngspice itself is unmodified; this file is BSD-3-Clause like it.
 */
#include <emscripten.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "ngspice/ngspice.h"
#include "ngspice/cpdefs.h"
#include "ngspice/ftedefs.h"
#include "ngspice/dvec.h"
#include "ngspice/plot.h"
#include "ngspice/fteext.h"
#include "ngspice/sharedspice.h"

EM_JS(void, js_out, (const char *s), { if (Module.ngOut) Module.ngOut(UTF8ToString(s)); });
EM_JS(void, js_exit, (int st, int quit), { if (Module.ngExit) Module.ngExit(st, quit); });

static int cb_char(char *s, int id, void *u) { (void)id; (void)u; js_out(s); return 0; }
static int cb_stat(char *s, int id, void *u) { (void)s; (void)id; (void)u; return 0; }
static int cb_exit(int st, NG_BOOL unload, NG_BOOL quit, int id, void *u) { (void)unload; (void)id; (void)u; js_exit(st, quit ? 1 : 0); return 0; }
static int cb_bg(NG_BOOL running, int id, void *u) { (void)running; (void)id; (void)u; return 0; }

EMSCRIPTEN_KEEPALIVE int ngw_init(void) { return ngSpice_Init(cb_char, cb_stat, cb_exit, NULL, NULL, cb_bg, NULL); }
EMSCRIPTEN_KEEPALIVE int ngw_cmd(const char *c) { return ngSpice_Command((char *)c); }

/* a growable string */
static char *buf = NULL;
static size_t len = 0, cap = 0;
static void put(const char *s) {
    size_t n = strlen(s);
    if (len + n + 1 > cap) { cap = (len + n + 1) * 2 + 4096; buf = realloc(buf, cap); }
    memcpy(buf + len, s, n + 1); len += n;
}
static void putq(const char *s) {   /* a JSON string */
    char t[8];
    put("\"");
    for (; s && *s; s++) {
        unsigned char ch = (unsigned char)*s;
        if (ch == '"' || ch == '\\') { t[0] = '\\'; t[1] = ch; t[2] = 0; put(t); }
        else if (ch < 0x20) { snprintf(t, sizeof t, "\\u%04x", ch); put(t); }
        else { t[0] = ch; t[1] = 0; put(t); }
    }
    put("\"");
}
static void puti(long v) { char t[32]; snprintf(t, sizeof t, "%ld", v); put(t); }

EMSCRIPTEN_KEEPALIVE const char *ngw_plots(void) {
    len = 0; put("[");
    int first = 1;
    for (struct plot *p = plot_list; p; p = p->pl_next) {
        if (p->pl_typename && strcmp(p->pl_typename, "const") == 0) continue;
        if (!first) put(","); first = 0;
        put("{\"name\":"); putq(p->pl_typename);
        put(",\"type\":"); putq(p->pl_name);
        put(",\"title\":"); putq(p->pl_title);
        put(",\"scale\":"); putq(p->pl_scale ? p->pl_scale->v_name : "");
        put(",\"vecs\":[");
        int fv = 1;
        for (struct dvec *v = p->pl_dvecs; v; v = v->v_next) {
            if (!fv) put(","); fv = 0;
            int cx = (v->v_flags & VF_COMPLEX) != 0;
            put("{\"name\":"); putq(v->v_name);
            put(",\"kind\":"); putq(ft_typenames(v->v_type));
            put(",\"complex\":"); puti(cx);
            put(",\"len\":"); puti(v->v_length);
            put(",\"ptr\":"); puti(cx ? (long)(size_t)v->v_compdata : (long)(size_t)v->v_realdata);
            put("}");
        }
        put("]}");
    }
    put("]");
    return buf;
}
