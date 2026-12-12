"""Shared strict OSM ring assembly; never invent closure or bridge gaps."""
import math
from collections import Counter

REGION = (57.2, -20.6, 57.9, -19.9)


def points(geometry, region=REGION):
    if not isinstance(geometry, list) or len(geometry) < 2:
        raise ValueError('missing or short member geometry')
    result = []
    for point in geometry:
        if not isinstance(point, dict):
            raise ValueError('invalid coordinate object')
        lon, lat = point.get('lon'), point.get('lat')
        if any(isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v)
               for v in (lon, lat)):
            raise ValueError('invalid non-finite coordinate')
        if not (region[0] <= lon <= region[2] and region[1] <= lat <= region[3]):
            raise ValueError('coordinate outside the Mauritius import region')
        result.append([lon, lat])
    return result


def cross(a, b, c):
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])


def on_segment(point, a, b):
    return (abs(cross(a, b, point)) <= 1e-14
            and min(a[0], b[0]) <= point[0] <= max(a[0], b[0])
            and min(a[1], b[1]) <= point[1] <= max(a[1], b[1]))


def intersects(a, b, c, d):
    ab_c, ab_d, cd_a, cd_b = cross(a, b, c), cross(a, b, d), cross(c, d, a), cross(c, d, b)
    if ((ab_c > 0) != (ab_d > 0) and (cd_a > 0) != (cd_b > 0)
            and all(v != 0 for v in (ab_c, ab_d, cd_a, cd_b))):
        return True
    return any(on_segment(p, q, r) for p, q, r in ((c, a, b), (d, a, b), (a, c, d), (b, c, d)))


def validate_ring(ring):
    if len(ring) < 4 or ring[0] != ring[-1]:
        raise ValueError('open or short ring; no closure invented')
    if len({tuple(p) for p in ring[:-1]}) < 3:
        raise ValueError('ring has fewer than three distinct vertices')
    edges = list(zip(ring, ring[1:]))
    if any(a == b for a, b in edges):
        raise ValueError('ring has a zero-length edge')
    # Subtract the origin to avoid cancellation at geographic coordinate magnitudes.
    origin = ring[0]
    area = sum(cross(origin, a, b) for a, b in edges)
    if abs(area) <= 1e-15:
        raise ValueError('degenerate ring area')
    for i, (a, b) in enumerate(edges):
        for j in range(i + 1, len(edges)):
            if j == i + 1 or (i == 0 and j == len(edges) - 1):
                continue
            if intersects(a, b, *edges[j]):
                raise ValueError('self-intersecting ring')
    return ring


def inside(point, ring):
    """Strict interior: points on an edge are not accepted as a centre or hole."""
    x, y = point
    result = False
    for a, b in zip(ring, ring[1:]):
        if on_segment(point, a, b):
            return False
        if (a[1] > y) != (b[1] > y):
            if x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]:
                result = not result
    return result


def rings_intersect(a, b):
    return any(intersects(p, q, r, s) for p, q in zip(a, a[1:]) for r, s in zip(b, b[1:]))


def join_rings(fragments):
    """Join only unique shared endpoints; never bridge gaps or guess at branches."""
    closed, pending = [], []
    for fragment in fragments:
        if fragment[0] == fragment[-1]:
            closed.append(validate_ring(fragment))
        else:
            pending.append(fragment)
    degrees = Counter(tuple(end) for fragment in pending for end in (fragment[0], fragment[-1]))
    if any(degree != 2 for degree in degrees.values()):
        raise ValueError('open or ambiguous relation endpoint degree')
    while pending:
        ring = list(pending.pop(0))
        while ring[-1] != ring[0]:
            matches = [(i, fragment) for i, fragment in enumerate(pending)
                       if ring[-1] == fragment[0] or ring[-1] == fragment[-1]]
            if len(matches) != 1:
                raise ValueError('open or ambiguous relation endpoint join')
            i, fragment = matches[0]
            pending.pop(i)
            if ring[-1] == fragment[-1]:
                fragment = fragment[::-1]
            ring.extend(fragment[1:])
        closed.append(validate_ring(ring))
    return closed


def polygon_geometry(element, region=REGION):
    if element['type'] == 'way':
        return [[validate_ring(points(element.get('geometry'), region))]]
    if element['type'] != 'relation' or element.get('tags', {}).get('type') != 'multipolygon':
        raise ValueError('only polygon ways and multipolygon relations are supported')
    roles = {'outer': [], 'inner': []}
    for member in element.get('members', []):
        role = member.get('role')
        if member.get('type') != 'way' or role not in roles:
            raise ValueError('unsupported relation member type or missing ring role')
        roles[role].append(points(member.get('geometry'), region))
    outers, inners = join_rings(roles['outer']), join_rings(roles['inner'])
    if not outers:
        raise ValueError('missing relation outer ring')
    for i, outer in enumerate(outers):
        for other in outers[i + 1:]:
            if rings_intersect(outer, other) or inside(outer[0], other) or inside(other[0], outer):
                raise ValueError('intersecting or nested relation outer rings')
    polygons = [[outer] for outer in outers]
    for inner in inners:
        owners = [i for i, outer in enumerate(outers)
                  if not rings_intersect(inner, outer) and all(inside(point, outer) for point in inner[:-1])]
        if len(owners) != 1:
            raise ValueError('inner ring outside or intersecting an outer ring')
        polygon = polygons[owners[0]]
        for other in polygon[1:]:
            if rings_intersect(inner, other) or inside(inner[0], other) or inside(other[0], inner):
                raise ValueError('intersecting or nested inner rings')
        polygon.append(inner)
    return polygons


