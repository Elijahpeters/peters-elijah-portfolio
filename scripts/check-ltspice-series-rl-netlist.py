#!/usr/bin/env python3
"""Check an actual LTspice-generated .net; never infers a netlist from .asc."""
import argparse
import re
from decimal import Decimal
from pathlib import Path


def source(path):
    data = path.read_bytes()
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return data.decode("utf-16")
    if data[:40:2].count(0) > 8:
        return data.decode("utf-16-be")
    if data[1:40:2].count(0) > 8:
        return data.decode("utf-16-le")
    return data.decode("utf-8-sig")


def number(token):
    match = re.fullmatch(r"([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)([numk]?)", token.lower().replace("µ","u"))
    if not match:
        raise ValueError("Unrecognized number: " + token)
    multiplier = {"":0,"n":-9,"u":-6,"m":-3,"k":3}[match[2]]
    return Decimal(match[1]).scaleb(multiplier)


def check(path):
    elements = {}
    transients = []
    end = False
    for line in source(path).lower().splitlines():
        tokens = line.split()
        if not tokens or tokens[0].startswith("*"):
            continue
        name, *rest = tokens
        if end:
            raise ValueError("Unexpected data after .end")
        if name == ".end" and not rest:
            end = True
        elif name == ".tran":
            transients.append(rest)
        elif name in ("vrail", "lstore", "rdamp") and name not in elements:
            elements[name] = rest
        else:
            raise ValueError("Unexpected native deck record: " + name)
    if not end or set(elements) != {"vrail","lstore","rdamp"}:
        raise ValueError("Incorrect native component inventory")
    vp, vn, *v = elements["vrail"]
    a, b, *l = elements["lstore"]
    ra, rb, *r = elements["rdamp"]
    if not (vn == rb == "0" and vp == a and b == ra and len({vp,b,"0"}) == 3):
        raise ValueError("Native physical topology or ordered pins differ")
    if v[0] == "dc":
        v.pop(0)
    if len(v)!=1 or number(v[0])!=6 or len(r)!=1 or number(r[0])!=39:
        raise ValueError("Incorrect source or load value")
    if len(l)!=2 or number(l[0])!=Decimal("0.000470") or l[1].split("=")[0]!="rser" or number(l[1].split("=")[1])!=0:
        raise ValueError("Incorrect inductor value or parasitics")
    if len(transients)!=1 or len(transients[0])!=5 or transients[0][4]!="uic":
        raise ValueError("Unexpected analysis")
    if list(map(number,transients[0][:4])) != [0,Decimal("0.000100"),0,Decimal("0.00000010")]:
        raise ValueError("Incorrect transient bounds")
    print("PASS LTspice .net: ordered pins, three nets, 6 V, 470 µH / Rser=0, 39 Ω, bounded transient")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("netlist", type=Path)
    check(parser.parse_args().netlist)
