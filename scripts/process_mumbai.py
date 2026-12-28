#!/usr/bin/env python3
"""
Preprocess mumbai-terraprinter.com.stl into:
  1. public/assets/mumbai_city.bin   (compact indexed binary mesh: walls, roofs, ground, roads)
  2. public/assets/mumbai_nav.json   (256x256 collision grid + road-snapped spawn/pickup/home points)
"""
import base64
import json
import math
import os
import struct
import sys

STL_PATH = sys.argv[1] if len(sys.argv) > 1 else (
    "/Users/suhanranjantripathy/.gemini/antigravity/brain/"
    "6d3aa00e-a116-49fc-869d-c35f1052d8a4/.user_uploaded/"
    "media_1798438653654_cb890612.stl"
)
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "assets")

GROUND_Z = 5.0
WATER_Z = 4.92
SCALE_XZ = 10.0   # ~2000m x 2000m playable Mumbai city
SCALE_Y = 22.0    # Dramatic skyline proportions for 2km scale
GRID_SIZE = 256

# Arterial road network in world meters (half-width 13m => 26m wide avenues)
ROAD_HALF_W = 13.0
EW_ROADS = [-720.0, -360.0, 0.0, 340.0, 760.0]  # z coordinates, spanning x in [-760, 760]
NS_ROADS = [-680.0, -240.0, 220.0, 680.0]        # x coordinates, spanning z in [-760, 840] (includes bridges!)
ROAD_X_MIN, ROAD_X_MAX = -760.0, 760.0
ROAD_Z_MIN, ROAD_Z_MAX = -760.0, 840.0


def is_on_arterial_road(x, z, pad=0.0):
    hw = ROAD_HALF_W + pad
    if ROAD_X_MIN - hw <= x <= ROAD_X_MAX + hw:
        for rz in EW_ROADS:
            if abs(z - rz) <= hw:
                return True
    if ROAD_Z_MIN - hw <= z <= ROAD_Z_MAX + hw:
        for rx in NS_ROADS:
            if abs(x - rx) <= hw:
                return True
    return False


class MeshBucket:
    def __init__(self):
        self.vmap = {}
        self.positions = []
        self.indices = []

    def add_tri(self, p1, p2, p3):
        idx = []
        for p in (p1, p2, p3):
            key = (round(p[0], 2), round(p[1], 2), round(p[2], 2))
            vi = self.vmap.get(key)
            if vi is None:
                vi = len(self.positions) // 3
                self.vmap[key] = vi
                self.positions.extend((key[0], key[1], key[2]))
            idx.append(vi)
        if idx[0] != idx[1] and idx[1] != idx[2] and idx[0] != idx[2]:
            self.indices.extend(idx)

    def add_quad(self, p1, p2, p3, p4):
        self.add_tri(p1, p2, p3)
        self.add_tri(p1, p3, p4)


def build_road_network_mesh(roads_bucket, bridges_bucket):
    """Build clean asphalt road strips + bridge decks & side parapets."""
    y_road = 0.08
    hw = ROAD_HALF_W

    # East-West avenues (continuous)
    for rz in EW_ROADS:
        roads_bucket.add_quad(
            (ROAD_X_MIN - hw, y_road, rz - hw),
            (ROAD_X_MIN - hw, y_road, rz + hw),
            (ROAD_X_MAX + hw, y_road, rz + hw),
            (ROAD_X_MAX + hw, y_road, rz - hw),
        )

    # North-South avenues (slightly offset y at intersections to avoid z-fighting)
    y_ns = 0.09
    for rx in NS_ROADS:
        roads_bucket.add_quad(
            (rx - hw, y_ns, ROAD_Z_MIN - hw),
            (rx + hw, y_ns, ROAD_Z_MIN - hw),
            (rx + hw, y_ns, ROAD_Z_MAX + hw),
            (rx - hw, y_ns, ROAD_Z_MAX + hw),
        )

        # Bridge side railings across Mithi River (z in [360, 740])
        bz0, bz1 = 360.0, 740.0
        for side in (-1, 1):
            bx = rx + side * (hw + 0.6)
            w = 0.6
            h = 1.3
            # Outer face
            bridges_bucket.add_quad(
                (bx - w, -0.8, bz0), (bx + w, -0.8, bz0),
                (bx + w, h, bz0), (bx - w, h, bz0)
            )
            # Top rail
            bridges_bucket.add_quad(
                (bx - w, h, bz0), (bx + w, h, bz0),
                (bx + w, h, bz1), (bx - w, h, bz1)
            )
            # Side walls
            bridges_bucket.add_quad(
                (bx - w, -0.8, bz0), (bx - w, h, bz0),
                (bx - w, h, bz1), (bx - w, -0.8, bz1)
            )
            bridges_bucket.add_quad(
                (bx + w, -0.8, bz1), (bx + w, h, bz1),
                (bx + w, h, bz0), (bx + w, -0.8, bz0)
            )


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    with open(STL_PATH, "rb") as f:
        f.seek(80)
        tri_count = struct.unpack("<I", f.read(4))[0]
        raw = f.read()

    unpack = struct.Struct("<12fH").unpack_from

    # Pass 1: find XY bounds
    min_x = min_y = float("inf")
    max_x = max_y = float("-inf")
    for i in range(tri_count):
        _, _, _, x1, y1, z1, x2, y2, z2, x3, y3, z3, _ = unpack(raw, i * 50)
        for x, y in ((x1, y1), (x2, y2), (x3, y3)):
            if x < min_x: min_x = x
            if x > max_x: max_x = x
            if y < min_y: min_y = y
            if y > max_y: max_y = y

    cx = 0.5 * (min_x + max_x)
    cy = 0.5 * (min_y + max_y)

    w_min_x = (min_x - cx) * SCALE_XZ
    w_max_x = (max_x - cx) * SCALE_XZ
    w_min_z = -(max_y - cy) * SCALE_XZ
    w_max_z = -(min_y - cy) * SCALE_XZ

    def map_pt(x, y, z):
        wx = (x - cx) * SCALE_XZ
        wy = (z - GROUND_Z) * SCALE_Y
        if wy < -2.4:
            wy = -2.4
        wz = -(y - cy) * SCALE_XZ
        return (wx, wy, wz)

    walls = MeshBucket()
    roofs = MeshBucket()
    ground = MeshBucket()
    roads = MeshBucket()

    grid_max_z = [0.0] * (GRID_SIZE * GRID_SIZE)
    skipped_bottom = 0
    cleared_for_roads = 0
    kept_tris = 0

    for i in range(tri_count):
        _, _, _, x1, y1, z1, x2, y2, z2, x3, y3, z3, _ = unpack(raw, i * 50)
        max_z = max(z1, z2, z3)
        avg_z = (z1 + z2 + z3) / 3.0

        if max_z < WATER_Z:
            skipped_bottom += 1
            continue

        ux, uy, uz = x2 - x1, y2 - y1, z2 - z1
        vx, vy, vz = x3 - x1, y3 - y1, z3 - z1
        nx = uy * vz - uz * vy
        ny = uz * vx - ux * vz
        nz = ux * vy - uy * vx
        mag = math.sqrt(nx * nx + ny * ny + nz * nz)
        if mag < 1e-8:
            continue
        gnz = nz / mag

        if gnz < -0.45:
            skipped_bottom += 1
            continue

        p1 = map_pt(x1, y1, z1)
        p2 = map_pt(x2, y2, z2)
        p3 = map_pt(x3, y3, z3)

        # Clear any building geometry overlapping the carved arterial road corridors
        is_bldg = max_z > 5.06 or gnz < 0.72
        if is_bldg and avg_z > 5.03:
            tcx = (p1[0] + p2[0] + p3[0]) / 3.0
            tcz = (p1[2] + p2[2] + p3[2]) / 3.0
            if (
                is_on_arterial_road(tcx, tcz, pad=2.0)
                or is_on_arterial_road(p1[0], p1[2], pad=1.0)
                or is_on_arterial_road(p2[0], p2[2], pad=1.0)
                or is_on_arterial_road(p3[0], p3[2], pad=1.0)
            ):
                cleared_for_roads += 1
                continue

        # Update 2D navigation/collision grid for upward faces
        if gnz > 0.65:
            ax, az = p1[0], p1[2]
            bx, bz = p2[0], p2[2]
            cx_t, cz_t = p3[0], p3[2]
            gx0 = max(0, int((min(ax, bx, cx_t) - w_min_x) / (w_max_x - w_min_x) * (GRID_SIZE - 1)))
            gx1 = min(GRID_SIZE - 1, int((max(ax, bx, cx_t) - w_min_x) / (w_max_x - w_min_x) * (GRID_SIZE - 1)))
            gz0 = max(0, int((min(az, bz, cz_t) - w_min_z) / (w_max_z - w_min_z) * (GRID_SIZE - 1)))
            gz1 = min(GRID_SIZE - 1, int((max(az, bz, cz_t) - w_min_z) / (w_max_z - w_min_z) * (GRID_SIZE - 1)))
            inv_w = (w_max_x - w_min_x) / GRID_SIZE
            inv_h = (w_max_z - w_min_z) / GRID_SIZE
            denom = (bz - cz_t) * (ax - cx_t) + (cx_t - bx) * (az - cz_t)
            if abs(denom) > 1e-9:
                inv_d = 1.0 / denom
                for gz in range(gz0, gz1 + 1):
                    pz = w_min_z + (gz + 0.5) * inv_h
                    row = gz * GRID_SIZE
                    for gx in range(gx0, gx1 + 1):
                        px = w_min_x + (gx + 0.5) * inv_w
                        u = ((bz - cz_t) * (px - cx_t) + (cx_t - bx) * (pz - cz_t)) * inv_d
                        v = ((cz_t - az) * (px - cx_t) + (ax - cx_t) * (pz - cz_t)) * inv_d
                        if u >= -0.02 and v >= -0.02 and (u + v) <= 1.02:
                            if max_z > grid_max_z[row + gx]:
                                grid_max_z[row + gx] = max_z

        if gnz >= 0.72:
            if max_z <= 5.08:
                if avg_z >= WATER_Z:
                    ground.add_tri(p1, p2, p3)
                    kept_tris += 1
            else:
                roofs.add_tri(p1, p2, p3)
                kept_tris += 1
        else:
            walls.add_tri(p1, p2, p3)
            kept_tris += 1

    # Add paved arterial roads & river bridges
    build_road_network_mesh(roads, walls)

    # Write compact binary mesh (4 buckets: walls, roofs, ground, roads)
    bin_path = os.path.join(OUT_DIR, "mumbai_city.bin")
    buckets = [walls, roofs, ground, roads]
    with open(bin_path, "wb") as f:
        f.write(b"MCT1")
        f.write(struct.pack("<I", len(buckets)))
        for b in buckets:
            f.write(struct.pack("<II", len(b.positions) // 3, len(b.indices)))
        for b in buckets:
            f.write(struct.pack(f"<{len(b.positions)}f", *b.positions))
            f.write(struct.pack(f"<{len(b.indices)}I", *b.indices))

    bin_size = os.path.getsize(bin_path)

    # Encode 2D collision grid:
    # 0 = water, 1 = open ground, 2 = paved arterial road/bridge, 3..255 = building obstacle
    cells = bytearray(GRID_SIZE * GRID_SIZE)
    road_count = 0
    ground_count = 0
    water_count = 0
    bldg_count = 0
    inv_w = (w_max_x - w_min_x) / GRID_SIZE
    inv_h = (w_max_z - w_min_z) / GRID_SIZE

    for gz in range(GRID_SIZE):
        wz = w_min_z + (gz + 0.5) * inv_h
        row = gz * GRID_SIZE
        for gx in range(GRID_SIZE):
            wx = w_min_x + (gx + 0.5) * inv_w
            idx = row + gx
            if is_on_arterial_road(wx, wz, pad=0.0):
                cells[idx] = 2
                road_count += 1
                continue

            z = grid_max_z[idx]
            if z < WATER_Z:
                cells[idx] = 0
                water_count += 1
            elif z <= 5.14:
                cells[idx] = 1
                ground_count += 1
            else:
                h_m = (z - GROUND_Z) * SCALE_Y
                cells[idx] = min(255, max(3, 3 + int(h_m * 2.0)))
                bldg_count += 1

    # Generate spawn, pickup, and home points directly on paved arterial roads
    road_candidates = []
    for rz in EW_ROADS:
        for x in range(int(ROAD_X_MIN + 40), int(ROAD_X_MAX - 40), 70):
            road_candidates.append((float(x), rz, 1.571))  # facing +X
    for rx in NS_ROADS:
        for z in range(int(ROAD_Z_MIN + 40), int(ROAD_Z_MAX - 40), 70):
            # Skip middle of river bridges for spawns
            if 360.0 <= z <= 740.0:
                continue
            road_candidates.append((rx, float(z), 0.0))  # facing +Z

    # Player starts on Central Mumbai Link Road near SV Road intersection
    player_spawn = {"x": -240.0, "z": 0.0, "heading": 1.571}

    # Filter out intersection centers for pickups/homes so they sit cleanly along avenues
    def near_intersection(x, z):
        return any(abs(x - rx) < 28 for rx in NS_ROADS) and any(abs(z - rz) < 28 for rz in EW_ROADS)

    clean_road_pts = [(x, z) for (x, z, _) in road_candidates if not near_intersection(x, z)]

    pickup_points = [{"x": round(x, 1), "z": round(z, 1)} for i, (x, z) in enumerate(clean_road_pts) if i % 2 == 0][:48]
    home_points = [{"x": round(x, 1), "z": round(z, 1)} for i, (x, z) in enumerate(clean_road_pts) if i % 2 == 1][:48]

    nav = {
        "gridSize": GRID_SIZE,
        "worldMinX": round(w_min_x, 2),
        "worldMaxX": round(w_max_x, 2),
        "worldMinZ": round(w_min_z, 2),
        "worldMaxZ": round(w_max_z, 2),
        "groundY": 0.0,
        "playerSpawn": player_spawn,
        "pickupPoints": pickup_points,
        "homePoints": home_points,
        "cells": base64.b64encode(bytes(cells)).decode("ascii"),
    }

    nav_path = os.path.join(OUT_DIR, "mumbai_nav.json")
    with open(nav_path, "w", encoding="utf-8") as f:
        json.dump(nav, f)

    nav_size = os.path.getsize(nav_path)

    print(f"Input triangles : {tri_count:,}")
    print(f"Kept triangles  : {kept_tris:,} (skipped {skipped_bottom:,} bottom, cleared {cleared_for_roads:,} for roads)")
    print(f"Walls           : {len(walls.positions)//3:,} verts, {len(walls.indices)//3:,} tris")
    print(f"Roofs           : {len(roofs.positions)//3:,} verts, {len(roofs.indices)//3:,} tris")
    print(f"Ground          : {len(ground.positions)//3:,} verts, {len(ground.indices)//3:,} tris")
    print(f"Roads           : {len(roads.positions)//3:,} verts, {len(roads.indices)//3:,} tris")
    print(f"Output mesh     : {bin_path} ({bin_size/1024/1024:.2f} MB)")
    print(f"Output nav      : {nav_path} ({nav_size/1024:.1f} KB)")
    print(f"Grid breakdown  : paved_road={road_count:,}, ground={ground_count:,}, building={bldg_count:,}, water={water_count:,}")
    print(f"Player spawn    : {player_spawn}")
    print(f"Pickups / Homes : {len(pickup_points)} / {len(home_points)}")


if __name__ == "__main__":
    main()
