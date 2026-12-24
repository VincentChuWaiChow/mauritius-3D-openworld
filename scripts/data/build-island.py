"""Bake the explorer's island from open data: relief mesh, land cover, lagoon and lakes.

Build tool only. Needs numpy, scipy, rasterio, pillow and shapely; the app needs none.
Usage: python3 scripts/data/build-island.py <cache-dir>
Missing inputs (about 13 MB of files and 60 MB of image windows) are fetched into the
cache once. Coordinates are the app's world units: x east, z south, 1 = 10 m, as in
src/explorer/core/geo.js. Provenance and limits: public/explorer/island/README.md
"""
import hashlib, io, json, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
import rasterio
import shapely
from affine import Affine
from PIL import Image
from rasterio.features import geometry_mask, shapes
from rasterio.warp import transform as warp, transform_bounds
from rasterio.windows import from_bounds
from scipy import ndimage as nd
from scipy.spatial import Delaunay

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public/explorer/island'
REGION = (57.22, -20.62, 57.90, -19.90)
WORLDCOVER = 'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_S21E057_Map.tif'
DEM = 'https://copernicus-dem-30m.s3.amazonaws.com/{0}/{0}.tif'
SENTINEL = '/vsicurl/https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/40/K/EC/{}/{}/{}/{}.tif'
SCENES = ['S2B_40KEC_20200319_1_L2A', 'S2A_40KEC_20201119_0_L2A', 'S2A_40KEC_20211104_1_L2A',
          'S2B_40KEC_20220128_0_L2A', 'S2A_40KEC_20230518_0_L2A']

KINDS = ['sea', 'forest', 'grass', 'cane', 'town', 'sand', 'lake', 'rock']
LEVELS = 8                                   # one byte = kind * 8 + tone: bare to green up to town, dark to light after it
X0, Z0, W, H, CELL = -2560.0, -3008.0, 1664, 1904, 3.2   # land raster: 32 m
SEA_MARGIN, SEA_CELL = 400.0, 4.8                        # sea raster: 48 m, reaching past the reef
HARBOUR = (57.4906, -20.1500, 205)           # Port Louis: bright and flat like a beach, but all quays
TOLERANCE = 1.5                              # largest height error at the 32 m samples: 15 m, and less at landmarks
CLOSE = [(57.3213, -20.4541, 90, .15), (57.5115, -20.3179, 32, .3), (57.3860, -20.4431, 45, .3)]
# The 30 m DEM cuts off thin rock spires. The three highest summits get their published heights (it has
# 814, 734 and 768 m): the highest point of the data there, metres, and the radius of the spire in units.
SPIRES = [(57.40778, -20.40889, 828, 8), (57.55472, -20.19250, 820, 11), (57.52889, -20.19833, 812, 8)]
# The 30 m DEM also smears the Chamarel falls into a slope. Satellite images show the shadow of a sheer
# wall facing west, so it is cut in: rim line and river bed relative to the mapped falls. Published
# drops range from 83 m to 127 m without a survey; this one is 90 m, over two lava layers.
FALLS, RIM_LEVEL = (57.3859833, -20.4430526), 24.4
RIM = [(-3, 34), (-2.6, 20), (-2, 8), (-1.4, 1), (-3, -3.5), (-7, -6.8), (-12, -7.8), (-17, -6), (-20.5, -1)]
RIVER, BED_LEVELS = [(-6, 1), (-7, 14), (-9, 28), (-14, 42)], (15.4, 15.2, 15.0, 14.6)

# --- the app's projection -------------------------------------------------------------
A, E2, LON0, LAT0, RAD = 6378137.0, 6.69437999014e-3, 57.55, -20.25, np.pi / 180


def arc(lat):
    f, e4, e6 = lat * RAD, E2**2, E2**3
    return A * ((1 - E2/4 - 3*e4/64 - 5*e6/256) * f - (3*E2/8 + 3*e4/32 + 45*e6/1024) * np.sin(2*f)
                + (15*e4/256 + 45*e6/1024) * np.sin(4*f) - 35*e6/3072 * np.sin(6*f))


def east(lat):
    return A / np.sqrt(1 - E2 * np.sin(lat * RAD)**2) * np.cos(lat * RAD)


def project(lon, lat):
    return (lon - LON0) * RAD * east(lat) / 10, (arc(LAT0) - arc(lat)) / 10


LATS = np.linspace(-20.9, -19.6, 26001)


def unproject(x, z):
    lat = np.interp(arc(LAT0) - np.asarray(z) * 10, arc(LATS), LATS)
    return LON0 + np.asarray(x) * 10 / east(lat) / RAD, lat


class Raster:
    """A source image, or a stack of them, that can be read at world positions."""
    def __init__(self, data, transform, crs=4326):
        self.data, self.inverse, self.crs = data.astype(np.float32), ~transform, crs

    def at(self, x, z, order=1):
        lon, lat = unproject(x, z)
        if self.crs != 4326:
            lon, lat = (np.array(v).reshape(np.shape(x)) for v in warp('EPSG:4326', f'EPSG:{self.crs}', np.ravel(lon), np.ravel(lat)))
        c, r = self.inverse * (lon, lat)
        read = lambda band: nd.map_coordinates(band, [r - .5, c - .5], order=order, mode='nearest')
        return read(self.data) if self.data.ndim == 2 else np.stack([read(band) for band in self.data])


def grid(x0, z0, w, h, cell):
    return np.meshgrid(x0 + (np.arange(w) + .5) * cell, z0 + (np.arange(h) + .5) * cell)


def mask(areas, x0, z0, w, h, cell):
    """Which centres of that grid lie in any of the areas."""
    return geometry_mask(areas, (h, w), Affine(cell, 0, x0, 0, cell, z0), invert=True)


# --- inputs ---------------------------------------------------------------------------
def fetch(cache, name, url):
    path = cache / name
    if not path.exists():
        urllib.request.urlretrieve(url, part := path.with_suffix('.part'))      # a broken download must not pass for the file
        part.rename(path)
    return path


def sentinel(cache):
    """Medians over near-cloudless scenes at 20 m: red, near infrared, their mean with green
    and blue, and green minus infrared, which removes most sun glint from the lagoon."""
    path = cache / f'sentinel2-{hashlib.sha256(repr((SCENES, REGION)).encode()).hexdigest()[:8]}.npz'   # other inputs, other file
    if not path.exists():
        def read(job):
            scene, band = job
            with rasterio.open(SENTINEL.format(scene[10:14], int(scene[14:16]), scene, band), overview_level=0) as src:
                window = from_bounds(*transform_bounds('EPSG:4326', src.crs, *REGION), src.transform).round_offsets().round_lengths()
                return src.read(1, window=window, boundless=True, fill_value=0), src.window_transform(window)
        with ThreadPoolExecutor(8) as pool:
            reads = list(pool.map(read, [(s, b) for s in SCENES for b in ('B02', 'B03', 'B04', 'B08')]))
        stack = np.array([a for a, _ in reads], np.float32).reshape(len(SCENES), 4, *reads[0][0].shape)
        stack[np.broadcast_to(stack[:, :1] == 0, stack.shape)] = np.nan
        blue, green, red, nir = np.moveaxis(stack, 1, 0)
        median = lambda a: np.nan_to_num(np.nanmedian(a, 0))
        np.savez(part := path.with_suffix('.part.npz'), transform=list(reads[0][1])[:6], red=median(red), nir=median(nir),
                 light=median((blue + green + red) / 3), glint_free=median(green - nir))
        part.rename(path)
    data = np.load(path)
    return Raster(np.stack([data[k] for k in ('red', 'nir', 'light', 'glint_free')]), Affine(*data['transform']), 32740)


def load(cache):
    cover = rasterio.open(fetch(cache, 'worldcover.tif', WORLDCOVER))
    window = from_bounds(*REGION, cover.transform).round_offsets().round_lengths()
    tiles = [rasterio.open(fetch(cache, f'dem_s{s}.tif', DEM.format(f'Copernicus_DSM_COG_10_S{s}_00_E057_00_DEM'))) for s in (20, 21)]
    dem = Raster(np.concatenate([t.read(1) for t in tiles]), tiles[0].transform)
    coast = json.loads((ROOT / 'public/explorer/mauritius-osm.json').read_text())['land']
    rings = [np.stack(project(*np.array(ring[:-1]).T), 1) for ring in coast]
    return cover.read(1, window=window), cover.window_transform(window), dem, sentinel(cache), rings


# --- lakes: real shorelines, islets included --------------------------------------------
def lakes(cover, at, dem, s2, land):
    """Water has almost no infrared: contour that inside the mapped water, upsampled to 5 m."""
    found = []
    water, inland = nd.binary_dilation(cover == 80, iterations=2), land.buffer(-6)
    label, _ = nd.label(water)
    for i, box in enumerate(nd.find_objects(label), 1):
        r, c = box
        if (label[box] == i).sum() < 200 or 0 in (r.start, c.start) or r.stop == cover.shape[0] or c.stop == cover.shape[1]:
            continue                                                        # a pond, or the open sea
        (x0, z0), (x1, z1) = (project(*(at * p)) for p in ((c.start - 2, r.start - 2), (c.stop + 2, r.stop + 2)))
        w, h = int((x1 - x0) / .5), int((z1 - z0) / .5)
        x, z = grid(x0, z0, w, h, .5)
        inside = Raster(label == i, at).at(x, z, 0) > .5
        wet = inside & (s2.at(x, z)[1] < 900)
        wet = shapely.union_all([shapely.geometry.shape(s) for s, v in shapes(wet.astype(np.uint8), transform=Affine(.5, 0, x0, 0, .5, z0)) if v])
        for area in shapely.get_parts(wet.buffer(1).buffer(-2).buffer(1).simplify(.25)):   # rounds the steps, keeps 20 m islets
            if area.area < 250 or not inland.contains(area):
                continue
            area = shapely.Polygon(area.exterior, [hole for hole in area.interiors if shapely.Polygon(hole).area > 4])
            inner = mask([area.buffer(-2)], x0, z0, w, h, .5)
            found.append((area, max(float(np.median(dem.at(x[inner], z[inner]))), 0) / 10))
    return found


# --- relief: a mesh as fine as the ground is rough ---------------------------------------
def spires(ground):
    """Ground heights with the spires raised, and points that hold their shape in the mesh."""
    tops = [(np.array(project(lon, lat)), metres / 10, foot) for lon, lat, metres, foot in SPIRES]
    tops = [(at, top - ground(at[None])[0], foot) for at, top, foot in tops]
    raised = lambda p: ground(p) + sum(lift * np.clip(1 - np.hypot(*(p - at).T) / foot, 0, 1) ** 2 for at, lift, foot in tops)
    circle = np.c_[np.cos(turn := np.arange(8) * np.pi / 4), np.sin(turn)]
    return raised, np.concatenate([at + foot * share * circle[:8 if share else 1] for at, _, foot in tops for share in (0, .12, .3, .6, 1)])


def gorge(ground):
    """Ground heights with the gorge cut in, the points of its two-step wall, and the rim."""
    origin = np.array(project(*FALLS))
    rim, river = (shapely.LineString(np.array(line) + origin) for line in (RIM, RIVER))
    hollow = shapely.Polygon([*rim.coords, *(origin + [(-45, 0), (-45, 45), (-3, 45)])])
    along = np.array([river.project(shapely.Point(p)) for p in river.coords])

    def cut(p):
        y, at = ground(p), shapely.points(p)
        bed = np.interp(shapely.line_locate_point(river, at), along, BED_LEVELS)
        floor = np.minimum(y, bed + np.maximum(shapely.distance(river, at) - 3, 0) * .7)
        edge = np.maximum(y, RIM_LEVEL - .1 * shapely.distance(rim, at))
        return np.where(shapely.contains(hollow, at), floor, np.where(shapely.distance(rim, at) < 8, edge, y))

    wall, t = [], np.linspace(0, 1, 56)
    for step, share in ((0, 1), (.4, .5), (1, .46), (1.4, 0)):             # rim, ledge, foot
        p = shapely.get_coordinates(rim.offset_curve(-step).interpolate(t, normalized=True))
        foot = cut(p) if step else RIM_LEVEL
        level = foot + (RIM_LEVEL - foot) * share
        wall.append((p, ground(p) + (level - ground(p)) * np.minimum(np.minimum(t, 1 - t) * 8, 1)))   # fades out at both ends
    return cut, wall, rim


def relief(dem, s2, rings, water, land):
    """Insert the worst point of every triangle until no 32 m sample is off by more than the
    tolerance. Coast vertices are the mapped coastline at sea level. Bare cliffs come last."""
    measured = lambda p: np.maximum(dem.at(p[:, 0], p[:, 1]), 0) / 10
    raised, spire = spires(measured)
    height, wall, rim = gorge(raised)
    x, z = grid(X0, Z0, W, H, CELL)
    near = np.full(x.shape, TOLERANCE)
    for lon, lat, radius, fine in CLOSE:
        cx, cz = project(lon, lat)
        near[np.hypot(x - cx, z - cz) < radius] = fine
    keep = mask([land.buffer(-4)], X0, Z0, W, H, CELL)
    sample, limit = np.c_[x[keep], z[keep]], near[keep]
    clear = shapely.distance(rim, shapely.points(sample)) > 2               # no sample may dent the wall
    sample, limit = sample[clear], limit[clear]
    truth = height(sample)
    seeds = np.stack(np.meshgrid(*[np.arange(-2900, 3100, 160.)] * 2), -1).reshape(-1, 2)
    fixed = [seeds[shapely.contains_xy(land.buffer(-8), *seeds.T)], spire]
    level = [height(p) for p in fixed]
    for p, y in wall:
        fixed.append(p); level.append(y)
    for area, y in water:
        for ring in (area.exterior, *area.interiors):
            fixed.append(np.array(ring.coords[:-1])); level.append(np.full(len(fixed[-1]), y))
        a, b = np.meshgrid(*[np.arange(lo, hi, 8.) for lo, hi in zip(area.bounds[:2], area.bounds[2:])])
        inner = shapely.contains_xy(area.buffer(-3), a, b)
        fixed.append(np.c_[a[inner], b[inner]]); level.append(np.full(inner.sum(), y))
        lake = shapely.contains_xy(area, *sample.T)
        truth[lake] = y
    rings = [r.copy() for r in rings]
    while True:
        coast = np.concatenate(rings)
        inner, y = np.concatenate(fixed), np.concatenate(level)
        points, heights = np.r_[coast, inner], np.r_[np.zeros(len(coast)), y]
        mesh = Delaunay(points)
        # Every mapped shore segment must be an edge: halve the ones that are not.
        key = lambda p, q: np.minimum(p, q).astype(np.int64) << 32 | np.maximum(p, q)
        edges = np.concatenate([key(*mesh.simplices[:, side].T) for side in ([0, 1], [1, 2], [2, 0])])
        start, split = 0, 0
        for i, ring in enumerate(rings):
            a = start + np.arange(len(ring))
            lost = ~np.isin(key(a, np.roll(a, -1)), edges)
            start += len(ring); split += lost.sum()
            if lost.any():
                rings[i] = np.insert(ring, np.flatnonzero(lost) + 1, (ring[lost] + np.roll(ring, -1, 0)[lost]) / 2, 0)
        face = mesh.find_simplex(sample)
        t = mesh.transform[face]
        b = np.einsum('ijk,ik->ij', t[:, :2], sample - t[:, 2])
        weights = np.c_[b, 1 - b.sum(1)]
        error = np.abs((weights * heights[mesh.simplices[face]]).sum(1) - truth) / limit
        order = np.argsort(-error)
        worst = order[np.unique(face[order], return_index=True)[1]]
        worst = worst[error[worst] > 1]
        if not len(worst) and not split:
            break
        fixed.append(sample[worst]); level.append(truth[worst])
    corners = points[mesh.simplices]
    faces = mesh.simplices[shapely.contains_xy(land, *corners.mean(1).T)]
    a, b, c = np.moveaxis(points[faces], 1, 0)
    turn = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
    faces = np.where((turn > 0)[:, None], faces[:, [0, 2, 1]], faces)[np.abs(turn) > 1e-6]   # normals point up
    a, b, c = np.moveaxis(np.c_[points[:, 0], heights, points[:, 1]][faces], 1, 0)
    normal = np.cross(b - a, c - a)
    slope = np.hypot(normal[:, 0], normal[:, 2]) / normal[:, 1]
    x, y, z = ((a + b + c) / 3).T
    fx, fz = project(*FALLS)                                               # the gorge is bare round the falls only, more so near the rim
    bare = (np.hypot(x - fx, z - fz) < 5 + (y - BED_LEVELS[0]) * 1.2) | (raised(np.c_[x, z]) - measured(np.c_[x, z]) > .3)
    green = np.where(bare, 0, ndvi(*s2.at(x, z)))
    cliff = (slope > 1.2) & (green < .8) | (slope > .75) & (green < .65)
    used, faces = np.unique(faces[np.argsort(cliff, kind='stable')], return_inverse=True)
    assert len(used) <= 2**16, f'{len(used)} vertices are too many for 16-bit numbers'
    vertices = np.round(np.c_[points[used, 0] * 10, heights[used] * 100, points[used, 1] * 10]).astype(np.int16)
    return vertices, faces.reshape(-1, 3), int(cliff.sum()), np.abs(turn).sum() / 2


def strip(faces):
    """The same triangles, each placed and turned so that its first edge is one of the triangles before it."""
    left = {(a, b): (a, b, c) for p, q, r in faces.tolist() for a, b, c in ((p, q, r), (q, r, p), (r, p, q))}
    done, waiting = [], []
    for start in faces.tolist():
        waiting.append(tuple(start))
        while waiting:
            a, b, c = waiting.pop()
            if (a, b) in left:
                done.append((a, b, c))
                for edge in ((a, b), (b, c), (c, a)):
                    del left[edge]
                waiting += [left[edge] for edge in ((b, a), (c, b), (a, c)) if edge in left]
    return done


def pack(vertices, faces, cliffs):
    """The mesh as small numbers, which a web server compresses to a third: every vertex as the step from
    the one before it, every corner as its distance back from the next new vertex. Cliffs stay last."""
    corners = np.array(strip(faces[:len(faces) - cliffs]) + strip(faces[len(faces) - cliffs:])).ravel()
    order = np.argsort(np.unique(corners, return_index=True)[1])
    number = np.argsort(order)[corners]
    back = np.maximum.accumulate(np.r_[-1, number[:-1]]) + 1 - number
    return np.diff(vertices[order], axis=0, prepend=np.zeros((1, 3), int)).astype('<i2').tobytes() + back.astype('<u2').tobytes()


# --- rasters --------------------------------------------------------------------------
def ndvi(red, nir, *_):
    """Bare rock and sand near 0, dense leaves near 1."""
    return (nir - red) / (nir + red + 1)


def nearest(values, known):
    """Fill unknown cells from the closest known one."""
    return values[tuple(nd.distance_transform_edt(~known, return_distances=False, return_indices=True))]


def land_raster(cover, at, dem, s2, land, water):
    x, z = grid(X0, Z0, W, H, CELL)
    share = lambda *codes: Raster(nd.uniform_filter(np.isin(cover, codes).astype(np.float32), 3), at).at(x, z)
    shares = np.stack([share(10, 20, 90, 95), share(30), share(40), share(50), share(60)])
    shares = np.stack([nd.gaussian_filter(s, .7) for s in shares])          # drops single-pixel noise
    kind = shares.argmax(0) + 1
    inland = mask([land], X0, Z0, W, H, CELL)
    red, nir, light, _ = s2.at(x, z)
    green = nd.median_filter(ndvi(red, nir), 3)
    kind = nearest(kind, inland & (shares.max(0) > .2))
    # The bare shore, 40 m wide, is beach where it is bright and low, and basalt elsewhere. The foam at
    # the foot of the southern cliffs is as bright as sand: it is told apart by the high ground behind it.
    shore = inland & (nd.distance_transform_edt(inland) * CELL < 4)
    bright = nd.maximum_filter(np.where(green < .35, red, 0), 3) > 1700
    low = nd.uniform_filter(np.where(inland, dem.at(x, z), 0), 5) / nd.uniform_filter(inland.astype(np.float32), 5).clip(.04) < 9
    kind[shore & bright & low] = 5
    kind[shore & ~(bright & low) & ((green < .35) | (kind == 5))] = 7
    hx, hz = project(*HARBOUR[:2])
    kind[(kind >= 5) & (np.hypot(x - hx, z - hz) < HARBOUR[2])] = 4
    kind[(kind == 5) & (nd.distance_transform_edt(inland) * CELL > 15)] = 2   # bare soil inland, not beach
    kind[mask([area.buffer(-CELL / 2) for area, _ in water], X0, Z0, W, H, CELL)] = 6   # painted edges stay under the lake
    tone = np.where(kind < 5, (green - np.where(kind < 4, .4, 0)) / .5, (light - 500) / 2000)
    step = np.clip(np.round(nd.median_filter(nearest(tone, inland), 3) * (LEVELS - 1)), 0, LEVELS - 1)
    reach = nd.distance_transform_edt(~inland) < 4                          # filtering must not meet the sea
    return np.where(reach, kind * LEVELS + step, 0).astype(np.uint8), inland


def sea_raster(s2, land):
    w, h = int((W * CELL + 2 * SEA_MARGIN) / SEA_CELL), int((H * CELL + 2 * SEA_MARGIN) / SEA_CELL)
    x, z = grid(X0 - SEA_MARGIN, Z0 - SEA_MARGIN, w, h, SEA_CELL)
    offshore = ~mask([land.buffer(4)], X0 - SEA_MARGIN, Z0 - SEA_MARGIN, w, h, SEA_CELL)
    _, nir, _, glint_free = s2.at(x, z)
    shallow = np.clip((glint_free - 60) / 1500, 0, 1) ** .6
    surf = np.clip((nir - 420) / 1500, 0, 1)
    tint = nearest(shallow * .8 + surf * .2, offshore)
    edge = np.minimum.reduce([x - x.min(), x.max() - x, z - z.min(), z.max() - z]) / 200
    return np.round(nd.gaussian_filter(tint, .6) * np.clip(edge, 0, 1) * 255).astype(np.uint8)


def webp(pixels, **options):
    out = io.BytesIO()
    Image.fromarray(pixels).convert('RGB').save(out, 'WEBP', method=6, exact=True, **options)
    return out.getvalue()


def main(cache):
    cache.mkdir(parents=True, exist_ok=True)
    cover, at, dem, s2, rings = load(cache)
    land = shapely.union_all([shapely.Polygon(r) for r in rings]); shapely.prepare(land)
    water = lakes(cover, at, dem, s2, land)
    with ThreadPoolExecutor() as pool:
        mesh = pool.submit(relief, dem, s2, rings, water, land)
        pixels, inland = land_raster(cover, at, dem, s2, land, water)
        # Kind in red, tone in green, 32 apart: the app reads them back from a canvas, to which Safari's private windows add noise.
        split = np.dstack([pixels // LEVELS * 32 + 16, pixels % LEVELS * 32 + 16, pixels * 0])
        images = {'land.webp': pool.submit(webp, split, lossless=True, quality=50),
                  'sea.webp': pool.submit(webp, sea_raster(s2, land), quality=80)}
        vertices, faces, cliffs, area = mesh.result()
        files = {'relief.bin': pack(vertices, faces, cliffs),
                 **{name: image.result() for name, image in images.items()}}
    where = lambda lon, lat: KINDS[pixels[tuple(int((v - o) / CELL) for v, o in zip(project(lon, lat)[::-1], (Z0, X0)))] // LEVELS]
    known = {'Port Louis': (57.5012, -20.1609, 'town'), 'Curepipe': (57.5225, -20.3150, 'town'), 'Mare aux Vacoas': (57.4975, -20.3750, 'lake'),
             'Macchabee forest': (57.4400, -20.4050, 'forest')}
    for name, (lon, lat, kind) in known.items():
        assert where(lon, lat) == kind, f'{name} came out as {where(lon, lat)}'
    assert abs(area / land.area - 1) < .002, 'The mesh does not cover the mapped land'
    OUT.mkdir(exist_ok=True)
    for name, data in files.items():
        (OUT / name).write_bytes(data)
    flat = lambda ring: [round(float(v), 1) for v in np.array(ring.coords[:-1]).ravel()]
    index = {'schemaVersion': 1, 'bounds': [X0, Z0, X0 + W * CELL, Z0 + H * CELL], 'seaMargin': SEA_MARGIN, 'kinds': KINDS, 'levels': LEVELS,
             'vertices': len(vertices), 'triangles': len(faces), 'cliffs': cliffs,
             'lakes': [{'level': round(y, 2), 'rings': [flat(r) for r in (a.exterior, *a.interiors)]} for a, y in water],
             'sha256': {name: hashlib.sha256(data).hexdigest() for name, data in files.items()}}
    (OUT / 'index.json').write_text(json.dumps(index, separators=(',', ':')) + '\n')
    share = np.bincount(pixels[inland] // LEVELS, minlength=len(KINDS)) * (CELL * 10) ** 2 / 1e6
    print(f'{len(vertices)} vertices, {len(faces)} triangles, {cliffs} of them cliff, {area / 1e4:.1f} km2, {len(water)} lakes')
    print({k: round(v, 1) for k, v in zip(KINDS, share)}, 'km2')
    print({name: len(data) for name, data in files.items()}, 'index', (OUT / 'index.json').stat().st_size, 'bytes')


if __name__ == '__main__':
    main(Path(sys.argv[1]))
