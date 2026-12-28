#!/usr/bin/env python3
"""
Convert Mumbai OpenStreetMap JSON (Marine Drive / Nariman Point / Churchgate / Fort) into:
  1. public/assets/mumbai_city.bin   (4 buckets: walls, roofs, ground/parks, roads)
  2. public/assets/mumbai_nav.json   (256x256 collision grid + connected road spawns)
"""
import base64
import json
import math
import os
import struct
import sys
from collections import deque

OSM_PATH = sys.argv[1] if len(sys.argv) > 1 else "/tmp/mumbai_osm.json"
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "assets")

LAT0 = 18.932
LON0 = 72.828
M_PER_LAT = 110540.0
M_PER_LON = 111320.0 * math.cos(math.radians(LAT0))

GRID_SIZE = 256

DRIVABLE_HIGHWAYS = {
    "motorway": 12.0,
    "trunk": 12.0,
    "primary": 11.0,
    "secondary": 9.0,
    "tertiary": 7.5,
    "unclassified": 6.5,
    "residential": 6.0,
    "living_street": 5.5,
    "trunk_link": 8.0,
    "primary_link": 7.5,
    "secondary_link": 6.5,
    "service": 5.0,
}


def latlon_to_xz(lat, lon):
    x = (lon - LON0) * M_PER_LON
    z = -(lat - LAT0) * M_PER_LAT
    return (x, z)


def poly_area_2d(pts):
    a = 0.0
    n = len(pts)
    for i in range(n):
        x1, z1 = pts[i]
        x2, z2 = pts[(i + 1) % n]
        a += x1 * z2 - x2 * z1
    return 0.5 * a


def point_in_tri_2d(p, a, b, c):
    def sign(p1, p2, p3):
        return (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1])
    d1 = sign(p, a, b)
    d2 = sign(p, b, c)
    d3 = sign(p, c, a)
    has_neg = (d1 < -1e-6) or (d2 < -1e-6) or (d3 < -1e-6)
    has_pos = (d1 > 1e-6) or (d2 > 1e-6) or (d3 > 1e-6)
    return not (has_neg and has_pos)


def ear_clip_triangulate(pts):
    """Simple 2D ear clipping for CCW polygon; returns list of (p1, p2, p3) 2D tuples."""
    if len(pts) < 3:
        return []
    verts = list(pts)
    if poly_area_2d(verts) < 0:
        verts.reverse()

    tris = []
    guard = 0
    while len(verts) > 3 and guard < 2000:
        guard += 1
        ear_found = False
        n = len(verts)
        for i in range(n):
            a = verts[(i - 1) % n]
            b = verts[i]
            c = verts[(i + 1) % n]
            cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
            if cross <= 1e-6:
                continue
            if any(point_in_tri_2d(verts[j], a, b, c) for j in range(n) if j not in ((i - 1) % n, i, (i + 1) % n)):
                continue
            tris.append((a, b, c))
            verts.pop(i)
            ear_found = True
            break
        if not ear_found:
            break
    if len(verts) == 3:
        tris.append((verts[0], verts[1], verts[2]))
    return tris


class MeshBucket:
    def __init__(self, has_uv=False):
        self.has_uv = has_uv
        self.positions = []
        self.uvs = []
        self.indices = []

    def add_vertex(self, p, uv=(0.0, 0.0)):
        idx = len(self.positions) // 3
        self.positions.extend((round(p[0], 2), round(p[1], 2), round(p[2], 2)))
        if self.has_uv:
            self.uvs.extend((round(uv[0], 4), round(uv[1], 4)))
        return idx

    def add_tri(self, p1, p2, p3, uv1=(0, 0), uv2=(0, 0), uv3=(0, 0)):
        i1 = self.add_vertex(p1, uv1)
        i2 = self.add_vertex(p2, uv2)
        i3 = self.add_vertex(p3, uv3)
        self.indices.extend((i1, i2, i3))

    def add_quad(self, p1, p2, p3, p4, uv1=(0, 0), uv2=(1, 0), uv3=(1, 1), uv4=(0, 1)):
        i1 = self.add_vertex(p1, uv1)
        i2 = self.add_vertex(p2, uv2)
        i3 = self.add_vertex(p3, uv3)
        i4 = self.add_vertex(p4, uv4)
        self.indices.extend((i1, i2, i3, i1, i3, i4))


def dist_point_to_seg_sq(px, pz, ax, az, bx, bz):
    dx = bx - ax
    dz = bz - az
    l2 = dx * dx + dz * dz
    if l2 < 1e-8:
        return (px - ax) ** 2 + (pz - az) ** 2
    t = max(0.0, min(1.0, ((px - ax) * dx + (pz - az) * dz) / l2))
    proj_x = ax + t * dx
    proj_z = az + t * dz
    return (px - proj_x) ** 2 + (pz - proj_z) ** 2


def parse_height(tags, cx, cz):
    h = tags.get("height")
    if h:
        try:
            return max(6.0, min(90.0, float(str(h).replace("m", "").strip())))
        except ValueError:
            pass
    lvl = tags.get("building:levels")
    if lvl:
        try:
            return max(6.0, min(90.0, float(lvl) * 3.8))
        except ValueError:
            pass
    # Nariman Point (south-west) has taller towers; Fort has mid-rise heritage blocks
    base = 24.0 if (cx < -150 and cz > 100) else 15.0
    h_hash = (abs(int(cx * 13 + cz * 37)) % 18)
    return base + h_hash


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    with open(OSM_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)

    nodes = {}
    road_ways = []
    bldg_ways = []
    park_ways = []

    for el in data.get("elements", []):
        if el["type"] == "node":
            nodes[el["id"]] = latlon_to_xz(el["lat"], el["lon"])
        elif el["type"] == "way":
            tags = el.get("tags", {})
            hw = tags.get("highway")
            if hw in DRIVABLE_HIGHWAYS:
                road_ways.append((el, DRIVABLE_HIGHWAYS[hw]))
            elif "building" in tags:
                bldg_ways.append(el)
            elif tags.get("leisure") == "park":
                park_ways.append(el)

    # World bounds clipped cleanly around the fetched area
    w_min_x, w_max_x = -900.0, 900.0
    w_min_z, w_max_z = -900.0, 900.0

    walls = MeshBucket(has_uv=False)
    roofs = MeshBucket(has_uv=False)
    ground = MeshBucket(has_uv=False)
    roads = MeshBucket(has_uv=True)

    # 1. Build Road Mesh & Collect Road Segments for Collision/Clearing
    road_segs = []

    # Sort roads lowest priority first so major avenues layer cleanly on top without z-fighting
    road_ways_sorted = sorted(road_ways, key=lambda item: item[1])
    joint_caps = set()

    for way_idx, (way, half_w) in enumerate(road_ways_sorted):
        pts = [nodes[nid] for nid in way.get("nodes", []) if nid in nodes]
        if len(pts) < 2:
            continue
        # Layer by road width + tiny deterministic micro-offset to eliminate z-fighting
        y_road = 0.06 + (half_w / 12.0) * 0.06 + (way_idx % 7) * 0.002
        cum_d = 0.0

        for i in range(len(pts) - 1):
            x0, z0 = pts[i]
            x1, z1 = pts[i + 1]
            dx, dz = x1 - x0, z1 - z0
            seg_len = math.hypot(dx, dz)
            if seg_len < 0.5:
                continue

            road_segs.append((x0, z0, x1, z1, half_w))

            # Perpendicular right vector
            nx, nz = -dz / seg_len, dx / seg_len
            p1 = (x0 - nx * half_w, y_road, z0 - nz * half_w)
            p2 = (x0 + nx * half_w, y_road, z0 + nz * half_w)
            p3 = (x1 + nx * half_w, y_road, z1 + nz * half_w)
            p4 = (x1 - nx * half_w, y_road, z1 - nz * half_w)

            v0 = cum_d / 28.0
            v1 = (cum_d + seg_len) / 28.0
            roads.add_quad(p1, p2, p3, p4, (0.0, v0), (1.0, v0), (1.0, v1), (0.0, v1))
            cum_d += seg_len

            # Add clean asphalt joint cap at bends/intersections so corners have no gaps
            for jx, jz in ((x0, z0), (x1, z1)):
                jkey = (round(jx, 1), round(jz, 1), round(half_w, 1))
                if jkey not in joint_caps:
                    joint_caps.add(jkey)
                    y_cap = y_road - 0.004
                    r_cap = half_w * 0.98
                    segs_cap = 8
                    center_idx = roads.add_vertex((jx, y_cap, jz), (0.15, 0.5))
                    ring_idxs = []
                    for k in range(segs_cap):
                        ang = (k / segs_cap) * math.pi * 2.0
                        # CCW in (x,z) => use reverse order for +Y normal
                        rx = jx + math.cos(ang) * r_cap
                        rz = jz + math.sin(ang) * r_cap
                        ring_idxs.append(roads.add_vertex((rx, y_cap, rz), (0.15, 0.5)))
                    for k in range(segs_cap):
                        k_next = (k + 1) % segs_cap
                        roads.indices.extend((center_idx, ring_idxs[k_next], ring_idxs[k]))

    # 2. Build Parks (Oval Maidan, Azad Maidan, etc.)
    for way in park_ways:
        pts = [nodes[nid] for nid in way.get("nodes", []) if nid in nodes]
        if len(pts) >= 4 and pts[0] == pts[-1]:
            pts = pts[:-1]
        if len(pts) < 3:
            continue
        for a, b, c in ear_clip_triangulate(pts):
            # Swap b, c so normal points +Y (upward) in Three.js
            ground.add_tri((a[0], 0.03, a[1]), (c[0], 0.03, c[1]), (b[0], 0.03, b[1]))

    # 3. Build Buildings (skip any overlapping roads)
    bldg_polys = []
    skipped_on_road = 0
    for way in bldg_ways:
        pts = [nodes[nid] for nid in way.get("nodes", []) if nid in nodes]
        if len(pts) >= 4 and pts[0] == pts[-1]:
            pts = pts[:-1]
        if len(pts) < 3:
            continue

        cx = sum(p[0] for p in pts) / len(pts)
        cz = sum(p[1] for p in pts) / len(pts)
        if not (w_min_x <= cx <= w_max_x and w_min_z <= cz <= w_max_z):
            continue

        # Check if building centroid is inside any road
        on_road = False
        for ax, az, bx, bz, hw in road_segs:
            if dist_point_to_seg_sq(cx, cz, ax, az, bx, bz) < (hw + 1.5) ** 2:
                on_road = True
                break
        if on_road:
            skipped_on_road += 1
            continue

        h = parse_height(way.get("tags", {}), cx, cz)
        if poly_area_2d(pts) < 0:
            pts.reverse()

        # Side walls: pts is CCW in (x,z), so (bx->ax) bottom->top gives OUTWARD normal
        n = len(pts)
        for i in range(n):
            ax, az = pts[i]
            bx, bz = pts[(i + 1) % n]
            walls.add_quad(
                (bx, 0.0, bz),
                (ax, 0.0, az),
                (ax, h, az),
                (bx, h, bz),
            )

        # Roof: swap b, c so normal points +Y (upward)
        for a, b, c in ear_clip_triangulate(pts):
            roofs.add_tri((a[0], h, a[1]), (c[0], h, c[1]), (b[0], h, b[1]))

        bldg_polys.append((pts, h))

    # 4. Write compact binary mesh (MCT2: supports optional UV stream)
    # Keep MCT1 format for walls, roofs, ground, roads (4 buckets) + append road UVs as 5th float block?
    # Even simpler: write MCT2 with has_uv flag per bucket!
    bin_path = os.path.join(OUT_DIR, "mumbai_city.bin")
    buckets = [walls, roofs, ground, roads]
    with open(bin_path, "wb") as f:
        f.write(b"MCT2")
        f.write(struct.pack("<I", len(buckets)))
        for b in buckets:
            f.write(struct.pack("<III", len(b.positions) // 3, len(b.indices), 1 if b.has_uv else 0))
        for b in buckets:
            f.write(struct.pack(f"<{len(b.positions)}f", *b.positions))
            if b.has_uv:
                f.write(struct.pack(f"<{len(b.uvs)}f", *b.uvs))
            f.write(struct.pack(f"<{len(b.indices)}I", *b.indices))

    bin_size = os.path.getsize(bin_path)

    # 5. Rasterize 256x256 navigation grid
    # 0 = water (Back Bay west of Marine Drive), 1 = open ground/park, 2 = paved road, 3..255 = building
    cells = bytearray(GRID_SIZE * GRID_SIZE)
    cell_w = (w_max_x - w_min_x) / GRID_SIZE
    cell_h = (w_max_z - w_min_z) / GRID_SIZE

    # Default everything to 1 (open ground)
    for i in range(len(cells)):
        cells[i] = 1

    # Rasterize buildings first
    for pts, h in bldg_polys:
        min_bx = min(p[0] for p in pts)
        max_bx = max(p[0] for p in pts)
        min_bz = min(p[1] for p in pts)
        max_bz = max(p[1] for p in pts)
        gx0 = max(0, int((min_bx - w_min_x) / cell_w))
        gx1 = min(GRID_SIZE - 1, int((max_bx - w_min_x) / cell_w))
        gz0 = max(0, int((min_bz - w_min_z) / cell_h))
        gz1 = min(GRID_SIZE - 1, int((max_bz - w_min_z) / cell_h))
        val = min(255, max(3, 3 + int(h * 2.0)))
        for gz in range(gz0, gz1 + 1):
            pz = w_min_z + (gz + 0.5) * cell_h
            for gx in range(gx0, gx1 + 1):
                px = w_min_x + (gx + 0.5) * cell_w
                # Ray-cast point in polygon
                inside = False
                n = len(pts)
                j = n - 1
                for i in range(n):
                    xi, zi = pts[i]
                    xj, zj = pts[j]
                    if ((zi > pz) != (zj > pz)) and (px < (xj - xi) * (pz - zi) / ((zj - zi) or 1e-9) + xi):
                        inside = not inside
                    j = i
                if inside:
                    cells[gz * GRID_SIZE + gx] = val

    # Rasterize roads ON TOP of buildings/ground so roads are guaranteed drivable
    for ax, az, bx, bz, hw in road_segs:
        r_pad = hw
        gx0 = max(0, int((min(ax, bx) - r_pad - w_min_x) / cell_w))
        gx1 = min(GRID_SIZE - 1, int((max(ax, bx) + r_pad - w_min_x) / cell_w))
        gz0 = max(0, int((min(az, bz) - r_pad - w_min_z) / cell_h))
        gz1 = min(GRID_SIZE - 1, int((max(az, bz) + r_pad - w_min_z) / cell_h))
        r2 = r_pad * r_pad
        for gz in range(gz0, gz1 + 1):
            pz = w_min_z + (gz + 0.5) * cell_h
            for gx in range(gx0, gx1 + 1):
                px = w_min_x + (gx + 0.5) * cell_w
                if dist_point_to_seg_sq(px, pz, ax, az, bx, bz) <= r2:
                    cells[gz * GRID_SIZE + gx] = 2

    # Pick player spawn on the widest central road (near Marine Drive / Churchgate)
    best_road = max(road_segs, key=lambda s: s[4] if (-400 < s[0] < 400 and -400 < s[1] < 400) else 0)
    sx = 0.5 * (best_road[0] + best_road[2])
    sz = 0.5 * (best_road[1] + best_road[3])
    s_heading = round(math.atan2(best_road[2] - best_road[0], best_road[3] - best_road[1]), 3)
    player_spawn = {"x": round(sx, 2), "z": round(sz, 2), "heading": s_heading}

    # Flood-fill connected road cells from playerSpawn so all pickups/homes are 100% reachable
    sgx = max(2, min(GRID_SIZE - 3, int((sx - w_min_x) / cell_w)))
    sgz = max(2, min(GRID_SIZE - 3, int((sz - w_min_z) / cell_h)))
    visited = set()
    q = deque([(sgx, sgz)])
    visited.add((sgx, sgz))
    while q:
        cx_g, cz_g = q.popleft()
        for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, nz = cx_g + dx, cz_g + dz
            if 4 <= nx < GRID_SIZE - 4 and 4 <= nz < GRID_SIZE - 4 and (nx, nz) not in visited:
                if cells[nz * GRID_SIZE + nx] == 2:
                    visited.add((nx, nz))
                    q.append((nx, nz))

    connected_pts = []
    for gx, gz in visited:
        if (gx + gz) % 3 == 0:
            wx = round(w_min_x + (gx + 0.5) * cell_w, 1)
            wz = round(w_min_z + (gz + 0.5) * cell_h, 1)
            connected_pts.append((wx, wz))

    # Deterministic spaced selection
    def pick_spaced(pool, count, min_dist):
        chosen = []
        min_d2 = min_dist * min_dist
        for wx, wz in pool:
            if all((wx - cx2) ** 2 + (wz - cz2) ** 2 >= min_d2 for cx2, cz2 in chosen):
                chosen.append((wx, wz))
                if len(chosen) >= count:
                    break
        return [{"x": x, "z": z} for x, z in chosen]

    pool_a = sorted(connected_pts, key=lambda p: ((int(p[0] * 73856093) ^ int(p[1] * 19349663)) & 0xFFFF))
    pool_b = sorted(connected_pts, key=lambda p: ((int(p[0] * 83492791) ^ int(p[1] * 2971215073)) & 0xFFFF))
    pickup_points = pick_spaced(pool_a, 48, 90.0)
    home_points = pick_spaced(pool_b, 48, 95.0)

    nav = {
        "gridSize": GRID_SIZE,
        "worldMinX": w_min_x,
        "worldMaxX": w_max_x,
        "worldMinZ": w_min_z,
        "worldMaxZ": w_max_z,
        "groundY": 0.0,
        "playerSpawn": player_spawn,
        "pickupPoints": pickup_points,
        "homePoints": home_points,
        "cells": base64.b64encode(bytes(cells)).decode("ascii"),
    }

    nav_path = os.path.join(OUT_DIR, "mumbai_nav.json")
    with open(nav_path, "w", encoding="utf-8") as f:
        json.dump(nav, f)

    road_cells = sum(1 for c in cells if c == 2)
    bldg_cells = sum(1 for c in cells if c >= 3)
    print(f"Roads           : {len(road_segs)} segments, {len(roads.positions)//3:,} verts, {len(roads.indices)//3:,} tris")
    print(f"Buildings       : {len(bldg_polys)} structures (skipped {skipped_on_road} on roads)")
    print(f"Walls / Roofs   : {len(walls.indices)//3:,} / {len(roofs.indices)//3:,} tris")
    print(f"Parks (Ground)  : {len(ground.indices)//3:,} tris")
    print(f"Output mesh     : {bin_path} ({bin_size/1024:.1f} KB)")
    print(f"Output nav      : {nav_path} ({os.path.getsize(nav_path)/1024:.1f} KB)")
    print(f"Grid            : road={road_cells:,}, bldg={bldg_cells:,}, connected_road={len(visited):,}")
    print(f"Player spawn    : {player_spawn}")
    print(f"Pickups / Homes : {len(pickup_points)} / {len(home_points)}")


if __name__ == "__main__":
    main()
