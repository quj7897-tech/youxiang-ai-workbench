"""Use local photograph edges only where SAM's object outline is uncertain."""
from PIL import Image, ImageChops, ImageDraw, ImageFilter


def _box_mean(values, radius):
    import numpy as np
    # A separable running sum avoids storing a large window for each pixel.
    for axis in (0, 1):
        pad = [(0, 0)] * values.ndim
        pad[axis] = (radius, radius)
        padded = np.pad(values, pad, mode="edge")
        summed = np.cumsum(padded, axis=axis, dtype=np.float64)
        first = [slice(None)] * values.ndim
        last = first.copy()
        first[axis] = slice(radius * 2, None)
        last[axis] = slice(None, -(radius * 2 + 1))
        out = summed[tuple(first)].copy()
        tail = [slice(None)] * values.ndim
        tail[axis] = slice(1, None)
        out[tuple(tail)] -= summed[tuple(last)]
        values = (out / (radius * 2 + 1)).astype(np.float32)
    return values


def _alpha_guide(photo, selection, thumb, clicks):
    """Allow recovery inside a trusted, existing matte near SAM's own outline."""
    import numpy as np
    alpha = photo.getchannel("A")
    if alpha.getextrema()[0] == 255:
        return None
    quick = selection.copy()
    quick.thumbnail((480, 480), Image.Resampling.BOX)
    asset = np.asarray(alpha.resize(quick.size, Image.Resampling.BOX)) >= 128
    predicted = np.asarray(quick) >= 128
    if asset.mean() < .005 or asset.mean() > .992:
        return None
    for point in clicks:
        opacity = alpha.getpixel((round(point.x * (photo.width - 1)), round(point.y * (photo.height - 1))))
        if (opacity >= 128) != bool(point.label):
            return None
    common = (asset & predicted).sum()
    if common < .96 * asset.sum() or common < .93 * predicted.sum():
        return None
    # Recover only a local edge, never the full original selection. Leave
    # apparent holes/disconnected portions far from the selected mask untouched.
    m = np.asarray(thumb) >= 128
    reach = max(2, round(max(thumb.size) * .009))
    blurred = np.asarray(Image.fromarray(m.astype("uint8") * 255).filter(ImageFilter.BoxBlur(reach)))
    return np.clip((blurred.astype(np.float32) - 3) / 20, 0, 1)


def _color_models(photo, selection, points):
    import numpy as np
    thumb = selection.copy()
    thumb.thumbnail((1050, 1050), Image.Resampling.BOX)
    mask = np.asarray(thumb) >= 128
    if not mask.any():
        return None
    rgb = np.asarray(photo.resize(thumb.size, Image.Resampling.BILINEAR).convert("RGB"), dtype=np.float32)
    labels = Image.fromarray(mask.astype("uint8") * 255)
    radius = max(2, round(max(thumb.size) * .0045))
    inner = np.asarray(labels.filter(ImageFilter.BoxBlur(max(1, radius // 2))))
    band = np.asarray(labels.filter(ImageFilter.BoxBlur(radius)))
    band = (band > 1) & (band < 254)
    existing = _alpha_guide(photo, selection, thumb, points)
    if mask.all() and existing is None:
        return None
    models = []
    sample_radius = max(5, radius * 3)
    for stable in (inner >= 254, inner <= 1):
        support = _box_mean(stable.astype(np.float32), sample_radius)
        denominator = np.maximum(support, 1e-5)
        mean = _box_mean(rgb * stable[:, :, None], sample_radius) / denominator[:, :, None]
        energy = _box_mean(np.sum(rgb * rgb, axis=2) * stable, sample_radius) / denominator
        spread = np.sqrt(np.maximum(0, energy - np.sum(mean * mean, axis=2)))
        models.append((mean, spread, support))
    fg, fg_spread, fg_support = models[0]
    bg, bg_spread, bg_support = models[1]
    distance = np.sqrt(np.sum((fg - bg) ** 2, axis=2))
    # A textured shadow or a color shared by the object and the background
    # should not gain control of the contour solely because it is nearby.
    contrast = np.clip((distance - 35) / 35, 0, 1)
    reliability = np.clip((distance / (fg_spread + bg_spread + 12) - 1.15) * 1.25, 0, 1)
    coverage = np.clip((np.minimum(fg_support, bg_support) - .055) * 12, 0, 1)
    trust = Image.fromarray(np.rint(255 * band * contrast * reliability * coverage).astype("uint8"))
    recovery = None
    if existing is not None:
        # A pre-existing matte can include a piece of wall or a bright fringe.
        # Recover only pixels that resemble the locally selected side of the
        # edge; preserve SAM's exclusion of unrelated colors.
        fringe = (np.asarray(thumb) < 254)
        strength = existing * fringe * np.clip((fg_support - .03) * 10, 0, 1)
        tol = np.clip(22 + 1.45 * fg_spread, 22, 76)
        recovery = (Image.fromarray(np.rint(strength * 255).astype("uint8")),
                    Image.fromarray(np.rint(tol).astype("uint8")))
    if not trust.getbbox() and recovery is None:
        return None
    return (Image.fromarray(np.clip(fg, 0, 255).astype("uint8")),
            Image.fromarray(np.clip(bg, 0, 255).astype("uint8")), trust, recovery)


def refine_selection(photo, selection, points):
    """Return selection opacity; the router subsequently clips it to source alpha."""
    import numpy as np
    base = selection.resize(photo.size, Image.Resampling.BILINEAR) if selection.size != photo.size else selection
    models = _color_models(photo, selection, points)
    if models is None:
        return base
    foreground, background, trust, recovery = models
    # Clicking near the boundary has priority over moving the edge to similar
    # colors. Restore SAM's response in a small neighborhood around each prompt.
    pen = ImageDraw.Draw(trust)
    for point in points:
        x, y = point.x * (trust.width - 1), point.y * (trust.height - 1)
        pen.ellipse((x - 2, y - 2, x + 2, y + 2), fill=0)
        if recovery:
            ImageDraw.Draw(recovery[0]).ellipse((x - 2, y - 2, x + 2, y + 2), fill=0)
    active = ImageChops.lighter(trust, recovery[0]) if recovery else trust
    out = base.copy()
    sx, sy = trust.width / photo.width, trust.height / photo.height
    for top in range(0, photo.height, 160):
        bottom = min(photo.height, top + 160)
        # Limit per-pixel computation to a strip surrounding meaningful edges.
        area = active.crop((0, max(0, int(top * sy) - 1), trust.width,
                           min(trust.height, int(bottom * sy) + 2))).getbbox()
        if area is None:
            continue
        left = max(0, int(area[0] / sx) - 2)
        right = min(photo.width, int(np.ceil(area[2] / sx)) + 2)
        target = (left, top, right, bottom)
        dst = (right-left, bottom-top)
        sample = (left*sx, top*sy, min(trust.width, right*sx), min(trust.height, bottom*sy))
        def region(layer):
            return np.asarray(layer.resize(dst, Image.Resampling.BILINEAR, box=sample), dtype=np.float32)
        fg, bg = region(foreground), region(background)
        strength = region(trust) / 255
        color = np.asarray(photo.crop(target).convert("RGB"), dtype=np.float32)
        direction = fg - bg
        delta = color - bg
        length = np.maximum(np.sum(direction * direction, axis=2), 1)
        amount = np.clip(np.sum(delta * direction, axis=2) / length, 0, 1)
        residual = delta - amount[:, :, None] * direction
        # Reject an unrelated detail of a third color, e.g. a zip pull against
        # patterned water: retain SAM's judgement for these ambiguous pixels.
        strength *= np.clip(1.4 - np.sqrt(np.sum(residual * residual, axis=2) / length) * 2.5, 0, 1)
        candidate = 255 * np.clip((amount - .18) / .64, 0, 1)
        previous = np.asarray(base.crop(target), dtype=np.float32)
        modified = previous + strength * (candidate - previous)
        if recovery:
            difference = np.sqrt(np.sum((color - fg) ** 2, axis=2))
            tolerance = region(recovery[1])
            gain = region(recovery[0]) / 255 * np.clip((1.5 * tolerance - difference) / tolerance, 0, 1)
            modified += gain * (255 - modified)
        opacity = np.rint(modified).astype("uint8")
        out.paste(Image.fromarray(opacity), (left, top))
    return out
