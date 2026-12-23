#!/usr/bin/env python3
"""Turns recorded canvas calls into PNG files, so scenes can be looked at without a browser.

This is a stand-in: Cairo with the Inter typeface, not a browser's canvas. It shows layout,
colour and overlaps. It says nothing about real fonts, speed or smoothness.

Usage: python3 stand-in.py frames.json out-folder   (frames.json comes from frames.mjs)
"""
import ctypes
import json
import sys
from ctypes import c_char_p, c_double, c_int, c_void_p
from pathlib import Path

C = ctypes.CDLL("libcairo.so.2")
for name in ("cairo_image_surface_create", "cairo_create"):
    getattr(C, name).restype = c_void_p
ARGS = {
    "cairo_create": [c_void_p], "cairo_set_source_rgba": [c_void_p] + [c_double] * 4,
    "cairo_move_to": [c_void_p, c_double, c_double], "cairo_line_to": [c_void_p, c_double, c_double],
    "cairo_rectangle": [c_void_p] + [c_double] * 4, "cairo_arc": [c_void_p] + [c_double] * 5,
    "cairo_new_path": [c_void_p], "cairo_new_sub_path": [c_void_p], "cairo_fill": [c_void_p], "cairo_fill_preserve": [c_void_p],
    "cairo_stroke": [c_void_p], "cairo_stroke_preserve": [c_void_p], "cairo_set_line_width": [c_void_p, c_double],
    "cairo_set_line_cap": [c_void_p, c_int], "cairo_set_line_join": [c_void_p, c_int],
    "cairo_set_dash": [c_void_p, c_void_p, c_int, c_double],
    "cairo_select_font_face": [c_void_p, c_char_p, c_int, c_int], "cairo_set_font_size": [c_void_p, c_double],
    "cairo_show_text": [c_void_p, c_char_p], "cairo_text_path": [c_void_p, c_char_p],
    "cairo_surface_write_to_png": [c_void_p, c_char_p], "cairo_destroy": [c_void_p], "cairo_surface_destroy": [c_void_p],
}
for name, args in ARGS.items():
    getattr(C, name).argtypes = args


def colour(cr, text, alpha):
    r, g, b = (int(text[i:i + 2], 16) / 255 for i in (1, 3, 5))
    C.cairo_set_source_rgba(cr, r, g, b, alpha)


def face(cr, weight, size):
    family = b"Inter ExtraBold" if weight >= 780 else b"Inter" if weight >= 620 else b"Inter Medium"
    C.cairo_select_font_face(cr, family, 0, 1 if 620 <= weight < 780 else 0)
    C.cairo_set_font_size(cr, size)


def draw(ops, width, height, out):
    surface = C.cairo_image_surface_create(0, width, height)
    cr = C.cairo_create(surface)
    for op, *a in ops:
        if op == "begin":
            C.cairo_new_path(cr)
        elif op == "move":
            C.cairo_move_to(cr, *a)
        elif op == "line":
            C.cairo_line_to(cr, *a)
        elif op == "rect":
            C.cairo_rectangle(cr, *a)
        elif op == "arc":
            C.cairo_new_sub_path(cr)
            C.cairo_arc(cr, *a)
        elif op == "fill":
            colour(cr, *a)
            C.cairo_fill_preserve(cr)
        elif op == "stroke":
            colour(cr, a[0], a[1])
            C.cairo_set_line_width(cr, a[2])
            C.cairo_set_line_cap(cr, 1 if a[3] == "round" else 0)
            C.cairo_set_line_join(cr, 1)
            dash = (c_double * len(a[4]))(*a[4])
            C.cairo_set_dash(cr, dash, len(a[4]), 0)
            C.cairo_stroke_preserve(cr)
        elif op == "fillRect":
            C.cairo_new_path(cr)
            C.cairo_rectangle(cr, *a[:4])
            colour(cr, a[4], a[5])
            C.cairo_fill(cr)
        elif op == "text":
            kind, text, x, y, size, weight, fill, alpha, line = a
            C.cairo_new_path(cr)
            face(cr, weight, size)
            colour(cr, fill, alpha)
            C.cairo_move_to(cr, x, y)
            if kind == "fill":
                C.cairo_show_text(cr, text.encode())
            else:
                C.cairo_set_line_width(cr, line)
                C.cairo_set_line_join(cr, 1)
                C.cairo_set_dash(cr, None, 0, 0)
                C.cairo_text_path(cr, text.encode())
                C.cairo_stroke(cr)
    C.cairo_surface_write_to_png(surface, str(out).encode())
    C.cairo_destroy(cr)
    C.cairo_surface_destroy(surface)


if __name__ == "__main__":
    frames = json.loads(Path(sys.argv[1]).read_text())
    folder = Path(sys.argv[2])
    folder.mkdir(parents=True, exist_ok=True)
    for frame in frames:
        draw(frame["ops"], frame["W"], frame["H"], folder / f"{frame['name']}.png")
    print(f"{len(frames)} pictures in {folder}")
